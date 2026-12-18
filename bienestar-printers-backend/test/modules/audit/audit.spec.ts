import { ForbiddenException } from '@nestjs/common';
import {
  evaluateAuditRules,
  groupUnitReportsByRecipient,
} from '../../../src/modules/audit/domain/audit-rules.engine';
import { AuditService } from '../../../src/modules/audit/audit.service';

describe('P4-T1: AuditModule — Explainable Rules AUD-01..07 & Multi-Unit Recipient Consolidation', () => {
  const now = new Date('2026-12-18T16:00:00Z'); // Friday 10:00 MX

  it('triggers all 7 rules AUD-01 through AUD-07 with human-review framing (CONSTITUTION P5)', () => {
    const alerts = evaluateAuditRules({
      now,
      unitId: '4',
      printers: [
        {
          assetId: '821',
          name: 'Zapotlan del Rey',
          estado: 'OPERACION',
          lastReadAt: new Date('2026-12-15T10:00:00Z'), // > 48h offline -> AUD-06
        },
      ],
      deliveries: [
        {
          id: '50',
          assetId: '812',
          reconciliationStatus: 'EARLY_REQUEST_MISMATCH', // -> AUD-07 HIGH
          sheetsDelivered: 5000,
          sheetsAccounted: 2100,
        },
        {
          id: '51',
          assetId: '818',
          reconciliationStatus: 'UNTRACKED_SURPLUS', // -> AUD-07 MEDIUM
          sheetsDelivered: 5000,
          sheetsAccounted: 5800,
        },
      ],
      userCounters: [
        { assetId: '812', expediente: '1001', totalPages: 100, quotaPages: 500, isVisitor: false },
        { assetId: '812', expediente: '1002', totalPages: 110, quotaPages: 500, isVisitor: false },
        { assetId: '812', expediente: '1003', totalPages: 95, quotaPages: 500, isVisitor: false },
        { assetId: '812', expediente: '1004', totalPages: 900, quotaPages: 500, isVisitor: false }, // > quota & > mean+2sd -> AUD-01
        { assetId: '812', expediente: '99999999', totalPages: 12, quotaPages: 150, isVisitor: true }, // visitor > 0 -> AUD-05
      ],
      jobLogs: [
        // After-hours Saturday job -> AUD-02 + keyword -> AUD-04
        {
          id: 'j1',
          assetId: '812',
          expediente: '1004',
          jobTimestamp: new Date('2026-12-12T22:00:00Z'), // Saturday 16:00 MX
          jobType: 'PRINT',
          pages: 10,
          copies: 0,
          documentName: 'tarea_primaria_matematicas.pdf',
        },
        // Copy burst >= 30 copies in 10 minutes -> AUD-03
        {
          id: 'j2',
          assetId: '812',
          expediente: '1002',
          jobTimestamp: new Date('2026-12-17T16:00:00Z'),
          jobType: 'COPY',
          pages: 1,
          copies: 18,
          documentName: null,
        },
        {
          id: 'j3',
          assetId: '812',
          expediente: '1002',
          jobTimestamp: new Date('2026-12-17T16:05:00Z'),
          jobType: 'COPY',
          pages: 1,
          copies: 15,
          documentName: null,
        },
      ],
    });

    const codes = new Set(alerts.map((a) => a.ruleCode));
    expect(codes).toEqual(
      new Set(['AUD-01', 'AUD-02', 'AUD-03', 'AUD-04', 'AUD-05', 'AUD-06', 'AUD-07']),
    );

    const aud04 = alerts.find((a) => a.ruleCode === 'AUD-04')!;
    expect(aud04.summary).toMatch(/Revisión humana sugerida/i);
    expect(aud04.severity).toBe('INFO');

    const aud07High = alerts.find((a) => a.ruleCode === 'AUD-07' && a.severity === 'HIGH');
    const aud07Med = alerts.find((a) => a.ruleCode === 'AUD-07' && a.severity === 'MEDIUM');
    expect(aud07High).toBeDefined();
    expect(aud07Med).toBeDefined();
  });

  it('consolidates Jalisco (unit 4) + Colima (unit 6) into ONE email for lgutierrez while isolating Oaxaca (unit 1)', () => {
    const grouped = groupUnitReportsByRecipient([
      {
        unitId: '1',
        unitName: 'Valles Centrales',
        recipients: ['farmengol@alimentacionbienestar.gob.mx', 'lbarroso@alimentacionbienestar.gob.mx'],
        alerts: [{ ruleCode: 'AUD-06', severity: 'OPERATIONAL', summary: 'Offline Oax' } as any],
      },
      {
        unitId: '4',
        unitName: 'Jalisco',
        recipients: ['lgutierrez@alimentacionbienestar.gob.mx'],
        alerts: [{ ruleCode: 'AUD-07', severity: 'HIGH', summary: 'Descuadre Jalisco' } as any],
      },
      {
        unitId: '6',
        unitName: 'Colima',
        recipients: ['lgutierrez@alimentacionbienestar.gob.mx'],
        alerts: [{ ruleCode: 'AUD-05', severity: 'INFO', summary: 'Visitante Colima' } as any],
      },
    ]);

    const luisBundle = grouped.find((g) => g.recipient === 'lgutierrez@alimentacionbienestar.gob.mx');
    expect(luisBundle).toBeDefined();
    expect(luisBundle!.sections.map((s) => s.unitId)).toEqual(['4', '6']);

    const fortinoBundle = grouped.find((g) => g.recipient === 'farmengol@alimentacionbienestar.gob.mx');
    expect(fortinoBundle!.sections.map((s) => s.unitId)).toEqual(['1']);
  });

  it('AuditService.dispatchBiweeklyReport respects AUDIT_MAIL_DRY_RUN=true and reviewAlert blocks cross-unit access', async () => {
    const alertRepo: any = {
      find: jest.fn().mockResolvedValue([
        { id: '1', unitId: '4', ruleCode: 'AUD-07', severity: 'HIGH', summary: 'Caja Jalisco', status: 'OPEN' },
        { id: '2', unitId: '6', ruleCode: 'AUD-05', severity: 'INFO', summary: 'Visitante Colima', status: 'OPEN' },
      ]),
      findOne: jest.fn().mockResolvedValue({ id: '99', unitId: '1', status: 'OPEN' }),
      save: jest.fn(async (v) => v),
      update: jest.fn(),
    };
    const dispatchLogRepo: any = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((v) => ({ id: '701', ...v })),
      save: jest.fn(async (v) => v),
    };
    const printerQb: any = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest
        .fn()
        .mockResolvedValueOnce({ unit: { uninom: 'Jalisco' } })
        .mockResolvedValueOnce({ unit: { uninom: 'Colima' } }),
    };
    const unitTechQb: any = {
      innerJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([
        { employee: { email: 'lgutierrez@alimentacionbienestar.gob.mx' } },
      ]),
    };
    const mailerService: any = { sendMail: jest.fn() };
    const service = new AuditService(
      alertRepo,
      {} as any,
      dispatchLogRepo,
      {} as any,
      {} as any,
      { createQueryBuilder: jest.fn(() => printerQb) } as any,
      { createQueryBuilder: jest.fn(() => unitTechQb) } as any,
      {
        getAdminClient: () => ({
          from: () => ({
            select: () => ({
              eq: () => ({ eq: jest.fn().mockResolvedValue({ data: [], error: null }) }),
            }),
          }),
        }),
      } as any,
      mailerService,
      { get: jest.fn(() => undefined) } as any,
    );

    const dispatchRes = await service.dispatchBiweeklyReport(['4', '6']);
    expect(dispatchRes.dryRun).toBe(true);
    expect(dispatchRes.dispatches).toHaveLength(1);
    expect(dispatchRes.dispatches[0].recipient).toBe('lgutierrez@alimentacionbienestar.gob.mx');
    expect(dispatchRes.dispatches[0].units.map((u: any) => u.unitId)).toEqual(['4', '6']);
    expect(mailerService.sendMail).not.toHaveBeenCalled();

    await expect(
      service.reviewAlert('99', ['4', '6'], { status: 'REVIEWED' }, 'lgutierrez@alimentacionbienestar.gob.mx'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('AuditService falls back to active INFORMATICA employees when unit_technicians and admin users are empty, and scheduled cycle scopes by SNMP_UNIT_IDS', async () => {
    const unitTechQb: any = {
      innerJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    const fromMock = jest.fn((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: () => ({ eq: jest.fn().mockResolvedValue({ data: [], error: null }) }),
          }),
        };
      }
      if (table === 'departments') {
        return {
          select: () => ({
            eq: jest.fn().mockResolvedValue({
              data: [
                { id: 50, areanom: 'CONTABILIDAD' },
                { id: 51, areanom: 'INFORMÁTICA REGIONAL' },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === 'employees') {
        return {
          select: () => ({
            in: jest.fn().mockResolvedValue({
              data: [
                { email: 'soporte.it@alimentacionbienestar.gob.mx', status: 'Activo' },
                { email: 'ex.it@alimentacionbienestar.gob.mx', status: 'Baja' },
              ],
              error: null,
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const service = new AuditService(
      { find: jest.fn().mockResolvedValue([]) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { createQueryBuilder: jest.fn(() => unitTechQb) } as any,
      { getAdminClient: () => ({ from: fromMock }) } as any,
      { sendMail: jest.fn() } as any,
      { get: jest.fn((k: string) => (k === 'SNMP_UNIT_IDS' ? '4,6' : undefined)) } as any,
    );

    const recipients = await service.resolveUnitAuditRecipients('22');
    expect(recipients).toEqual(['soporte.it@alimentacionbienestar.gob.mx']);

    const evalSpy = jest.spyOn(service, 'evaluateUnits').mockResolvedValue({
      evaluatedUnits: ['4', '6'],
      created: 0,
      skipped: 0,
    });
    const dispatchSpy = jest.spyOn(service, 'dispatchBiweeklyReport').mockResolvedValue({
      dryRun: true,
      periodKey: '2026-12-18',
      dispatches: [],
    });

    await service.runScheduledBiweeklyCycle();
    expect(evalSpy).toHaveBeenCalledWith(['4', '6']);
    expect(dispatchSpy).toHaveBeenCalledWith(['4', '6']);
  });
});
