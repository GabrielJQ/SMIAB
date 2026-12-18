import {
  buildSegmentedAccountPlan,
  sanitizeDocumentName,
  MAX_LOCAL_ACCOUNTS,
  VISITOR_ACCOUNT_ID,
} from '../../../src/modules/kyocera-accounting/domain/account-provisioning.engine';
import {
  KyoceraCcrxClient,
  parseKyoceraModelProps,
} from '../../../src/modules/kyocera-accounting/ccrx/kyocera-ccrx.client';

describe('P3-T1: KyoceraAccountingModule — Segmented <100 Provisioning & Per-IP Mutex CCRX Client', () => {
  describe('buildSegmentedAccountPlan', () => {
    it('segments active employees + support + 1 VISITANTE_CONTROLADO, enforces <=100 cap, and flags Baja deactivations', () => {
      const plan = buildSegmentedAccountPlan({
        departmentEmployees: [
          { expediente: '1029', name: 'Víctor Mejía', status: 'Activo' },
          { expediente: '6079', name: 'Jaime Navarro', status: 'Activo' },
          { expediente: '9001', name: 'Empleado Baja', status: 'Baja' },
          { expediente: 'ABC-BAD', name: 'Inválido', status: 'Activo' },
        ],
        unitSupportEmployees: [
          { expediente: '10785', name: 'Luis Gutiérrez', status: 'Activo' },
          { expediente: '1029', name: 'Víctor Mejía', status: 'Activo' }, // duplicate
        ],
        existingDeviceAccounts: [
          { expediente: '1029', totalPages: 120 },
          { expediente: '9001', totalPages: 450 }, // now Baja -> must deactivate
        ],
      });

      expect(plan.withinHardwareLimit).toBe(true);
      expect(plan.accountsToProvision.length).toBeLessThanOrEqual(MAX_LOCAL_ACCOUNTS);
      expect(plan.accountsToProvision.map((a) => a.expediente)).toEqual(
        expect.arrayContaining(['1029', '6079', '10785', VISITOR_ACCOUNT_ID]),
      );
      expect(plan.accountsToProvision.find((a) => a.expediente === '9001')).toBeUndefined();
      expect(plan.accountsToDeactivate).toEqual([
        expect.objectContaining({ expediente: '9001', lastTotalPages: 450 }),
      ]);
      expect(plan.skippedInvalid).toContain('ABC-BAD');
    });

    it('truncates document_name metadata to <= 120 chars (CONSTITUTION P6)', () => {
      const longName = 'A'.repeat(200);
      expect(sanitizeDocumentName(longName)).toHaveLength(120);
      expect(sanitizeDocumentName('   ')).toBeNull();
    });
  });

  describe('KyoceraCcrxClient per-IP mutex, model parser, and guaranteed logout', () => {
    it('parses _pp.<key> assignments from Kyocera CCRX .model.htm bodies', () => {
      const props = parseKyoceraModelProps(
        "_pp.HostName = 'KM-JALISCO-01';\n_pp.JobAccountingMode = \"On\";\n_pp.Info = 'A&nbsp;B';",
      );
      expect(props).toEqual({
        HostName: 'KM-JALISCO-01',
        JobAccountingMode: 'On',
        Info: 'A B',
      });
    });

    it('serializes concurrent operations on the SAME IP via per-IP mutex (CONSTITUTION P8)', async () => {
      const client = new KyoceraCcrxClient({ requestDelayMs: 0 });
      const timeline: string[] = [];

      const task1 = client.withIpLock('10.101.14.14', async () => {
        timeline.push('t1-start');
        await new Promise((r) => setTimeout(r, 30));
        timeline.push('t1-end');
        return 'r1';
      });
      const task2 = client.withIpLock('10.101.14.14', async () => {
        timeline.push('t2-start');
        timeline.push('t2-end');
        return 'r2';
      });

      const [r1, r2] = await Promise.all([task1, task2]);
      expect([r1, r2]).toEqual(['r1', 'r2']);
      expect(timeline).toEqual(['t1-start', 't1-end', 't2-start', 't2-end']);
    });

    it('always executes authLogout in finally even when action throws', async () => {
      const client = new KyoceraCcrxClient({ requestDelayMs: 0 });
      const loginSpy = jest
        .spyOn(client as any, 'login')
        .mockResolvedValue({ cookies: new Map([['cert_id', 'ok']]) });
      const logoutSpy = jest
        .spyOn(client as any, 'logout')
        .mockResolvedValue(undefined);

      await expect(
        client.withAdminSession('10.101.14.14', '1LT5Y04066', async () => {
          throw new Error('simulated failure');
        }),
      ).rejects.toThrow('simulated failure');

      expect(loginSpy).toHaveBeenCalledTimes(1);
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });
  });
});
