jest.mock('p-limit', () => () => (fn: () => unknown) => fn());
jest.mock('puppeteer', () => ({ launch: jest.fn() }));

import { getMetadataArgsStorage } from 'typeorm';
import { Asset } from '../../../src/modules/printers/entities/asset.entity';
import { AssetAssignment } from '../../../src/modules/printers/entities/asset-assignment.entity';
import { SnmpService } from '../../../src/modules/snmp/snmp.service';
import { PrintersRepository } from '../../../src/modules/printers/repositories/printers.repository';
import { PrintersService } from '../../../src/modules/printers/printers.service';
import { PrintersStatsService } from '../../../src/modules/printers/printers-stats.service';
import { ReportsExcelService } from '../../../src/modules/reports/services/reports-excel.service';
import { PrintersExcelService } from '../../../src/modules/printers/printers-excel.service';
import { TonersRepository } from '../../../src/modules/toners/repositories/toners.repository';
import { ReportType } from '../../../src/modules/reports/dto/export-report.dto';
import * as ExcelJS from 'exceljs';
import * as fs from 'fs';
import * as path from 'path';

const createMockQb = (overrides: Record<string, any> = {}) => {
  const qb: any = {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    innerJoin: jest.fn().mockReturnThis(),
    innerJoinAndSelect: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    addGroupBy: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([]),
    getRawMany: jest.fn().mockResolvedValue([]),
    getRawOne: jest.fn().mockResolvedValue({ total: 0 }),
    getCount: jest.fn().mockResolvedValue(0),
    getOne: jest.fn().mockResolvedValue(null),
    ...overrides,
  };
  return qb;
};

const hasBajaFilter = (qb: any): boolean => {
  const calls = [...qb.where.mock.calls, ...qb.andWhere.mock.calls];
  return calls.some(([sql]: [string]) => /estado/i.test(sql) && /BAJA/i.test(sql));
};

describe('P1-T2: Exclude assets.estado = BAJA and enforce asset_assignments.is_current = true', () => {
  it('maps estado and activo columns on Asset entity and isCurrent on AssetAssignment', () => {
    const assetCols = getMetadataArgsStorage()
      .columns.filter((c) => c.target === Asset)
      .map((c) => c.propertyName);
    const assignmentCols = getMetadataArgsStorage()
      .columns.filter((c) => c.target === AssetAssignment)
      .map((c) => c.propertyName);

    expect(assetCols).toContain('estado');
    expect(assetCols).toContain('activo');
    expect(assignmentCols).toContain('isCurrent');
  });

  it('SnmpService.executeSweep excludes BAJA assets and handlePrinterScanEvent skips BAJA printer', async () => {
    const qb = createMockQb({
      getMany: jest.fn().mockResolvedValue([
        { assetId: '811', unitId: '4', ipPrinter: '10.101.14.98' },
      ]),
    });
    const printerRepo: any = {
      createQueryBuilder: jest.fn().mockReturnValue(qb),
      findOne: jest.fn().mockResolvedValue({
        assetId: '810',
        unitId: '4',
        ipPrinter: '10.101.14.99',
        asset: { id: '810', estado: 'BAJA', activo: 'NO' },
      }),
      save: jest.fn(),
    };
    const snmp = new SnmpService(
      printerRepo,
      {} as any,
      {} as any,
      { processTonerTelemetry: jest.fn() } as any,
      { get: jest.fn((key: string) => (key === 'SNMP_MODE' ? 'simulation' : undefined)) } as any,
      { emit: jest.fn() } as any,
    );

    await snmp.forcePrinterUpdate(undefined, '4');
    expect(qb.innerJoin).toHaveBeenCalledWith('printer.asset', 'asset');
    expect(hasBajaFilter(qb)).toBe(true);

    // Even if an event arrives directly for asset_id=810 (BAJA), it must NOT be scanned/saved
    await snmp.handlePrinterScanEvent({ printerId: '810', forceClosing: false, sweepKey: '4' });
    expect(printerRepo.save).not.toHaveBeenCalled();
  });

  it('PrintersRepository filters out BAJA assets in unit, area, and unit history queries', async () => {
    const printerQb = createMockQb();
    const statQb = createMockQb();
    const repo = new PrintersRepository(
      {} as any,
      { createQueryBuilder: jest.fn().mockReturnValue(printerQb) } as any,
      { createQueryBuilder: jest.fn().mockReturnValue(statQb) } as any,
    );

    await repo.getPrintersByUnitQuery('4');
    expect(hasBajaFilter(printerQb)).toBe(true);

    printerQb.andWhere.mockClear();
    await repo.getPrintersByAreaQuery('10');
    expect(hasBajaFilter(printerQb)).toBe(true);

    await repo.getUnitHistoryQuery('4', 2026, 12);
    expect(hasBajaFilter(statQb)).toBe(true);
  });

  it('PrintersService.getOperationalStatus excludes BAJA assets from total and online counts', async () => {
    const qbTotal = createMockQb({ getCount: jest.fn().mockResolvedValue(15) });
    const qbOnline = createMockQb({ getCount: jest.fn().mockResolvedValue(14) });
    const printerRepo: any = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValueOnce(qbTotal)
        .mockReturnValueOnce(qbOnline),
      count: jest.fn(),
    };
    const service = new PrintersService(
      {} as any,
      {} as any,
      {} as any,
      printerRepo,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    const status = await service.getOperationalStatus('4');
    expect(status).toEqual({ total: 15, online: 14, offline: 1 });
    expect(printerRepo.count).not.toHaveBeenCalled();
    expect(hasBajaFilter(qbTotal)).toBe(true);
    expect(hasBajaFilter(qbOnline)).toBe(true);
  });

  it('PrintersStatsService excludes BAJA assets in attention alerts, toner stats, and top consumers', async () => {
    const alertQb = createMockQb();
    const tonerQb = createMockQb();
    const statQb = createMockQb();
    const printerQb = createMockQb();

    const statsService = new PrintersStatsService(
      {} as any,
      {} as any,
      {
        createQueryBuilder: jest.fn().mockReturnValue(printerQb),
        manager: { createQueryBuilder: jest.fn().mockReturnValue(tonerQb) },
      } as any,
      { createQueryBuilder: jest.fn().mockReturnValue(statQb) } as any,
      {} as any,
      { createQueryBuilder: jest.fn().mockReturnValue(alertQb), find: jest.fn() } as any,
    );

    await statsService.getPrintersRequiringAttention('4');
    expect(hasBajaFilter(alertQb)).toBe(true);

    await statsService.getUnitTonerStats('4', 2026, 12);
    expect(hasBajaFilter(tonerQb)).toBe(true);

    await statsService.getUnitTopPrintConsumers('4', 2026, 11);
    expect(hasBajaFilter(statQb)).toBe(true);

    await statsService.getUnitCombinedTopConsumers('4');
    expect(hasBajaFilter(printerQb)).toBe(true);
  });

  it('ReportsExcelService.exportExcel excludes BAJA assets', async () => {
    const printerQb = createMockQb({ getMany: jest.fn().mockResolvedValue([]) });
    const excelService = new ReportsExcelService(
      { createQueryBuilder: jest.fn().mockReturnValue(printerQb) } as any,
      { findOne: jest.fn(), find: jest.fn() } as any,
    );
    const res: any = {
      setHeader: jest.fn(),
      end: jest.fn(),
      write: jest.fn(),
      on: jest.fn(),
      once: jest.fn(),
      emit: jest.fn(),
    };

    await excelService.exportExcel('4', { type: ReportType.MONTHLY, year: 2026, month: 12 }, res);
    expect(hasBajaFilter(printerQb)).toBe(true);
  });

  it('PrintersExcelService.processExcelHistory excludes BAJA assets during IP lookup', async () => {
    const printerQb = createMockQb({ getMany: jest.fn().mockResolvedValue([]) });
    const excelImport = new PrintersExcelService(
      { createQueryBuilder: jest.fn().mockReturnValue(printerQb) } as any,
      {} as any,
    );
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['ip', 'dic-26', '', '', '']);
    ws.addRow(['', 'impresiones', 'copia', 'total', 'mensual']);
    ws.addRow(['10.101.14.99', 10, 5, 15, 15]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    await excelImport.processExcelHistory(buf, 2026, 12, ['4']);
    expect(printerQb.innerJoin).toHaveBeenCalledWith('printer.asset', 'asset');
    expect(hasBajaFilter(printerQb)).toBe(true);
  });

  it('TonersRepository excludes BAJA assets in TypeORM and Supabase unit queries', async () => {
    const tonerQb = createMockQb();
    const supabaseChain: any = {
      from: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      neq: jest.fn().mockReturnThis(),
      gte: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      limit: jest.fn().mockResolvedValue({ data: [], error: null }),
    };
    const tonersRepo = new TonersRepository(
      { getAdminClient: jest.fn().mockReturnValue(supabaseChain) } as any,
      { createQueryBuilder: jest.fn().mockReturnValue(tonerQb) } as any,
    );

    await tonersRepo.getUnitTonerHistoryQuery('4', 2026, 12);
    expect(hasBajaFilter(tonerQb)).toBe(true);

    tonerQb.andWhere.mockClear();
    await tonersRepo.getUnitTopConsumersQuery('4', 2026, 12);
    expect(hasBajaFilter(tonerQb)).toBe(true);

    await tonersRepo.getTonerHistoryByUnitQuery('4', 20);
    expect(supabaseChain.neq).toHaveBeenCalledWith('printers.assets.estado', 'BAJA');
  });

  it('ReportsConsumablesService resolves resguardante filtering asset_assignments.is_current = true', () => {
    const consumablesSource = fs.readFileSync(
      path.resolve(__dirname, '../../../src/modules/reports/services/reports-consumables.service.ts'),
      'utf8',
    );
    expect(consumablesSource).toMatch(/is_current\s*=\s*true/);
  });
});
