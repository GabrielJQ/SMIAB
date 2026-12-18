jest.mock('p-limit', () => () => (fn: () => unknown) => fn());
jest.mock('puppeteer', () => ({ launch: jest.fn() }));
jest.mock('../../../src/modules/reports/services/reports-consumables.service', () => ({
  ReportsConsumablesService: class ReportsConsumablesService {},
}));

import { TelemetryProcessor } from '../../../src/modules/snmp/processors/telemetry.processor';

describe('TelemetryProcessor', () => {
  let processor: TelemetryProcessor;
  let alertRepository: any;
  let printerStatusLogRepository: any;
  let tonerChangeRepository: any;
  let unitTechnicianRepository: any;
  let reportService: any;

  beforeEach(() => {
    alertRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => x),
    };
    printerStatusLogRepository = {
      findOne: jest.fn(),
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => x),
    };
    tonerChangeRepository = {
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => x),
    };
    unitTechnicianRepository = {
      createQueryBuilder: jest.fn(),
    };
    reportService = {
      enqueueConsumableRequest: jest.fn().mockResolvedValue({ success: true }),
    };

    processor = new TelemetryProcessor(
      alertRepository,
      printerStatusLogRepository,
      tonerChangeRepository,
      unitTechnicianRepository,
      reportService,
    );
  });

  it('no hace nada si tonerLvl es null', async () => {
    await processor.processTonerTelemetry('777', null);
    expect(printerStatusLogRepository.findOne).not.toHaveBeenCalled();
  });

  it('crea TONER_LOW cuando el nivel es ≤ 33% y no hay alerta pendiente', async () => {
    printerStatusLogRepository.findOne.mockResolvedValue({
      printerId: '777',
      tonerLevel: 40,
      recordedAt: new Date(Date.now() - 48 * 3600 * 1000),
    });

    await processor.processTonerTelemetry('777', 10, '10.101.21.4');

    expect(alertRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'TONER_LOW', printerId: '777' }),
    );
    expect(alertRepository.save).toHaveBeenCalled();
  });

  it('registra cambio legítimo old≤5 → new≥98', async () => {
    printerStatusLogRepository.findOne.mockResolvedValue({
      printerId: '777',
      tonerLevel: 3,
      recordedAt: new Date(Date.now() - 48 * 3600 * 1000),
    });
    // Evitar rama de TONER_LOW + correo: nivel alto
    await processor.processTonerTelemetry('777', 100);

    expect(tonerChangeRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        assetId: '777',
        detectionType: 'auto_detected',
      }),
    );
  });

  it('registra PREMATURE_CHANGE cuando new≥98 y old>5', async () => {
    printerStatusLogRepository.findOne.mockResolvedValue({
      printerId: '777',
      tonerLevel: 40,
      recordedAt: new Date(Date.now() - 48 * 3600 * 1000),
    });

    await processor.processTonerTelemetry('777', 100);

    expect(alertRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'PREMATURE_CHANGE' }),
    );
    expect(tonerChangeRepository.save).toHaveBeenCalled();
  });

  it('registra SUSPICIOUS_SWAP en caídas bruscas >10%', async () => {
    printerStatusLogRepository.findOne.mockResolvedValue({
      printerId: '777',
      tonerLevel: 80,
      recordedAt: new Date(Date.now() - 48 * 3600 * 1000),
    });

    await processor.processTonerTelemetry('777', 50);

    expect(alertRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'SUSPICIOUS_SWAP' }),
    );
  });

  it('registra alerta ASSET_MISMATCH cuando no existe una pendiente y actualiza metadata si ya existe', async () => {
    const mismatch = {
      expected: { marca: 'Lexmark', modelo: 'MX521', serie: 'OLD-1' },
      reported: { marca: 'Kyocera', modelo: 'ECOSYS MA4000wifx', serie: 'NEW-2' },
    };

    await processor.registerAssetMismatchAlert('800', mismatch);

    expect(alertRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        printerId: '800',
        type: 'ASSET_MISMATCH',
        status: 'PENDING',
      }),
    );
    expect(alertRepository.save).toHaveBeenCalledTimes(1);

    const existing = { id: 'a1', printerId: '800', type: 'ASSET_MISMATCH', status: 'PENDING', metadata: {} };
    alertRepository.findOne.mockResolvedValueOnce(existing);
    await processor.registerAssetMismatchAlert('800', mismatch);

    expect(alertRepository.create).toHaveBeenCalledTimes(1);
    expect(alertRepository.save).toHaveBeenCalledTimes(2);
    expect(existing.metadata).toEqual(expect.objectContaining({ expected: mismatch.expected, reported: mismatch.reported }));
  });
});
