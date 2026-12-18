jest.mock('p-limit', () => () => (fn: () => unknown) => fn());
jest.mock('puppeteer', () => ({ launch: jest.fn() }));

import * as fs from 'fs';
import * as path from 'path';
import { SnmpService } from '../../../src/modules/snmp/snmp.service';

describe('SnmpService — P1-T1 multi-unit isolation & asset overwrite protection', () => {
  const createMockQueryBuilder = (printers: any[] = []) => {
    const qb: any = {
      innerJoin: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(printers),
      getOne: jest.fn().mockResolvedValue(null),
    };
    return qb;
  };

  const buildService = (env: Record<string, string | undefined> = {}, printers: any[] = []) => {
    const qb = createMockQueryBuilder(printers);
    const printerRepository: any = {
      createQueryBuilder: jest.fn().mockReturnValue(qb),
      findOne: jest.fn(),
      save: jest.fn().mockImplementation(async (p) => p),
    };
    const printerMonthlyStatRepository: any = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(createMockQueryBuilder()),
      create: jest.fn((v) => v),
      save: jest.fn().mockImplementation(async (s) => s),
    };
    const assetRepository: any = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation(async (a) => a),
    };
    const telemetryProcessor: any = {
      processTonerTelemetry: jest.fn().mockResolvedValue(undefined),
      cleanupOldData: jest.fn().mockResolvedValue(undefined),
      registerAssetMismatchAlert: jest.fn().mockResolvedValue(undefined),
    };
    const configService: any = {
      get: jest.fn((key: string) => env[key]),
    };
    const eventEmitter: any = {
      emit: jest.fn(),
    };

    const service = new SnmpService(
      printerRepository,
      printerMonthlyStatRepository,
      assetRepository,
      telemetryProcessor,
      configService,
      eventEmitter,
    );

    return {
      service,
      qb,
      printerRepository,
      printerMonthlyStatRepository,
      assetRepository,
      telemetryProcessor,
      eventEmitter,
    };
  };

  describe('SNMP_UNIT_IDS scoping', () => {
    it('restricts executeSweep to configured SNMP_UNIT_IDS when set (e.g. 4,6)', async () => {
      const { service, qb, eventEmitter } = buildService(
        { SNMP_UNIT_IDS: '4, 6' },
        [
          { assetId: '101', unitId: '4', ipPrinter: '10.101.14.50' },
          { assetId: '102', unitId: '6', ipPrinter: '10.101.16.50' },
        ],
      );

      const res = await service.forcePrinterUpdate();

      expect(res.success).toBe(true);
      expect(qb.andWhere).toHaveBeenCalledWith(
        'printer.unit_id IN (:...allowedUnitIds)',
        { allowedUnitIds: ['4', '6'] },
      );
      expect(eventEmitter.emit).toHaveBeenCalledTimes(2);
    });

    it('blocks manual sweep for a unit outside SNMP_UNIT_IDS without querying DB', async () => {
      const { service, printerRepository, eventEmitter } = buildService(
        { SNMP_UNIT_IDS: '4,6' },
        [{ assetId: '1', unitId: '1', ipPrinter: '10.101.21.50' }],
      );

      const res = await service.forcePrinterUpdate(undefined, '1');

      expect(res.success).toBe(false);
      expect(printerRepository.createQueryBuilder).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalled();
    });

    it('preserves full Oaxaca backward compatibility when SNMP_UNIT_IDS is omitted', async () => {
      const { service, qb } = buildService({}, [
        { assetId: '1', unitId: '1', ipPrinter: '10.101.21.50' },
      ]);

      const res = await service.forcePrinterUpdate();

      expect(res.success).toBe(true);
      const unitInCalls = qb.andWhere.mock.calls.filter(
        ([sql]: [string]) => sql.includes('allowedUnitIds'),
      );
      expect(unitInCalls).toHaveLength(0);
    });
  });

  describe('syncAssetFromSnmp overwrite guard', () => {
    const fakeDriver = {
      getBrand: () => 'Kyocera',
      getModelName: jest.fn().mockResolvedValue('ECOSYS MA4000wifx'),
      getSerialNumber: jest.fn().mockResolvedValue('NEW-SERIAL-999'),
    };

    it('does NOT overwrite sai.assets by default and records mismatch alert', async () => {
      const { service, assetRepository, telemetryProcessor } = buildService({});
      assetRepository.findOne.mockResolvedValue({
        id: '800',
        marca: 'Lexmark',
        modelo: 'MX521',
        serie: 'OLD-SERIAL-111',
      });

      await (service as any).syncAssetFromSnmp('800', fakeDriver, {}, '4');

      expect(assetRepository.save).not.toHaveBeenCalled();
      expect(telemetryProcessor.registerAssetMismatchAlert).toHaveBeenCalledWith(
        '800',
        expect.objectContaining({
          expected: { marca: 'Lexmark', modelo: 'MX521', serie: 'OLD-SERIAL-111' },
          reported: { marca: 'Kyocera', modelo: 'ECOSYS MA4000wifx', serie: 'NEW-SERIAL-999' },
        }),
      );
    });

    it('allows overwrite only when SNMP_ALLOW_ASSET_OVERWRITE=true and unit is in scope', async () => {
      const { service, assetRepository, telemetryProcessor } = buildService({
        SNMP_UNIT_IDS: '4,6',
        SNMP_ALLOW_ASSET_OVERWRITE: 'true',
      });
      assetRepository.findOne.mockResolvedValue({
        id: '800',
        marca: 'Lexmark',
        modelo: 'MX521',
        serie: 'OLD-SERIAL-111',
      });

      await (service as any).syncAssetFromSnmp('800', fakeDriver, {}, '4');

      expect(assetRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: '800',
          marca: 'Kyocera',
          modelo: 'ECOSYS MA4000wifx',
          serie: 'NEW-SERIAL-999',
        }),
      );
      expect(telemetryProcessor.registerAssetMismatchAlert).not.toHaveBeenCalled();
    });

    it('blocks overwrite even when SNMP_ALLOW_ASSET_OVERWRITE=true if printer unit is outside SNMP_UNIT_IDS', async () => {
      const { service, assetRepository } = buildService({
        SNMP_UNIT_IDS: '4,6',
        SNMP_ALLOW_ASSET_OVERWRITE: 'true',
      });
      assetRepository.findOne.mockResolvedValue({
        id: '10',
        marca: 'Lexmark',
        modelo: 'MX521',
        serie: 'OAX-SERIAL',
      });

      await (service as any).syncAssetFromSnmp('10', fakeDriver, {}, '1');

      expect(assetRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('sweepState partitioned by unit_id', () => {
    it('tracks sweeps independently per unit_id without blocking another unit', async () => {
      const { service, printerRepository, eventEmitter } = buildService(
        { SNMP_UNIT_IDS: '4,6' },
      );

      const qb4 = createMockQueryBuilder([
        { assetId: '401', unitId: '4', ipPrinter: '10.101.14.1' },
      ]);
      const qb6 = createMockQueryBuilder([
        { assetId: '601', unitId: '6', ipPrinter: '10.101.16.1' },
      ]);
      printerRepository.createQueryBuilder
        .mockReturnValueOnce(qb4)
        .mockReturnValueOnce(qb6);

      const res4 = await service.forcePrinterUpdate(undefined, '4');
      expect(res4.success).toBe(true);
      expect((res4 as any).alreadyRunning).toBeUndefined();
      expect(service.getSweepStatus('4').running).toBe(true);
      expect(service.getSweepStatus('6').running).toBe(false);

      // Starting sweep for unit 6 must NOT be blocked by unit 4
      const res6 = await service.forcePrinterUpdate(undefined, '6');
      expect(res6.success).toBe(true);
      expect((res6 as any).alreadyRunning).toBeUndefined();
      expect(service.getSweepStatus('6').running).toBe(true);

      // Starting duplicate sweep for unit 4 IS blocked
      const res4Dup = await service.forcePrinterUpdate(undefined, '4');
      expect((res4Dup as any).alreadyRunning).toBe(true);

      // Completing unit 4 event finishes unit 4 without finishing unit 6
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'snmp.printer.scan',
        expect.objectContaining({ printerId: '401', sweepKey: '4' }),
      );
      (service as any).trackScanResult(true, '4');
      expect(service.getSweepStatus('4').running).toBe(false);
      expect(service.getSweepStatus('4').updated).toBe(1);
      expect(service.getSweepStatus('6').running).toBe(true);
    });

    it('intersects SNMP_UNIT_IDS in getSweepStatus so super_admin consolidated polling matches executeSweep', async () => {
      const { service } = buildService(
        { SNMP_UNIT_IDS: '4,6' },
        [
          { assetId: '401', unitId: '4', ipPrinter: '10.101.14.1' },
          { assetId: '601', unitId: '6', ipPrinter: '10.101.16.1' },
        ],
      );

      // super_admin has units ['1', '4', '6'], instance only allows ['4', '6']
      const res = await service.forcePrinterUpdate(undefined, ['1', '4', '6']);
      expect(res.success).toBe(true);

      const status = service.getSweepStatus(['1', '4', '6']);
      expect(status.running).toBe(true);
      expect(status.total).toBe(2);

      // Polling an unauthorized unit returns idle state
      expect(service.getSweepStatus('1').running).toBe(false);
    });
  });

  describe('.env.example documentation', () => {
    it('documents SNMP_UNIT_IDS and SNMP_ALLOW_ASSET_OVERWRITE', () => {
      const envExample = fs.readFileSync(
        path.resolve(__dirname, '../../../.env.example'),
        'utf8',
      );
      expect(envExample).toContain('SNMP_UNIT_IDS');
      expect(envExample).toContain('SNMP_ALLOW_ASSET_OVERWRITE');
    });
  });
});
