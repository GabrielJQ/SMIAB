jest.mock('p-limit', () => () => (fn: () => unknown) => fn());
jest.mock('puppeteer', () => ({ launch: jest.fn() }));

import { ForbiddenException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { UsersService } from '../../../src/modules/users/users.service';
import { PrintersAccessService } from '../../../src/modules/printers/printers-access.service';
import { PrintersController } from '../../../src/modules/printers/printers.controller';
import { PrintersExcelService } from '../../../src/modules/printers/printers-excel.service';

async function createExcelBuf(rows: any[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  rows.forEach((r, i) => r.forEach((v, j) => { ws.getRow(i + 1).getCell(j + 1).value = v; }));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('P1-T4: Multi-unit authorization (Jalisco + Colima), areaId->unitId fix, and Excel unit scoping', () => {
  describe('UsersService.resolveAuthorizedUnits', () => {
    it('resolves UNION(users.unit_id, unit_technicians.unit_id WHERE is_active=true) for Jalisco + Colima', async () => {
      const fromMock = jest.fn((table: string) => {
        if (table === 'employees') {
          return {
            select: () => ({
              ilike: jest.fn().mockResolvedValue({ data: [{ id: 366 }], error: null }),
            }),
          };
        }
        if (table === 'unit_technicians') {
          return {
            select: () => ({
              in: () => ({
                eq: jest.fn().mockResolvedValue({
                  data: [
                    { unit_id: 4, units: { id: 4, uninom: 'Jalisco' } },
                    { unit_id: 6, units: { id: 6, uninom: 'Colima' } },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'units') {
          return {
            select: () => ({
              in: () => ({
                order: jest.fn().mockResolvedValue({
                  data: [
                    { id: 4, uninom: 'Jalisco' },
                    { id: 6, uninom: 'Colima' },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      });

      const usersService = new UsersService({
        getAdminClient: () => ({ from: fromMock }),
      } as any);

      const units = await (usersService as any).resolveAuthorizedUnits({
        id: 5,
        email: 'lgutierrez@alimentacionbienestar.gob.mx',
        role: 'admin',
        unit_id: 4,
        units: { uninom: 'Jalisco' },
      });

      expect(units).toEqual([
        { id: '4', name: 'Jalisco' },
        { id: '6', name: 'Colima' },
      ]);
    });

    it('resolves all units for super_admin', async () => {
      const fromMock = jest.fn((table: string) => {
        if (table === 'units') {
          return {
            select: () => ({
              order: jest.fn().mockResolvedValue({
                data: [
                  { id: 1, uninom: 'Valles Centrales' },
                  { id: 4, uninom: 'Jalisco' },
                  { id: 6, uninom: 'Colima' },
                ],
                error: null,
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      });

      const usersService = new UsersService({
        getAdminClient: () => ({ from: fromMock }),
      } as any);

      const units = await (usersService as any).resolveAuthorizedUnits({
        id: 1,
        email: 'admin@admin.com',
        role: 'super_admin',
        unit_id: null,
      });

      expect(units.map((u: any) => u.id)).toEqual(['1', '4', '6']);
    });
  });

  describe('PrintersAccessService multi-unit validation', () => {
    it('allows access to any unit in authorized unitIds and rejects unauthorized units', async () => {
      const repo: any = {
        getPrinterByIdQuery: jest.fn(async (id: string) => {
          if (id === '401') return { assetId: '401', unitId: '4' };
          if (id === '601') return { assetId: '601', unitId: '6' };
          if (id === '101') return { assetId: '101', unitId: '1' };
          return null;
        }),
      };
      const access = new PrintersAccessService(repo);

      await expect(access.validatePrinterAccess('401', ['4', '6'] as any)).resolves.toMatchObject({ assetId: '401' });
      await expect(access.validatePrinterAccess('601', ['4', '6'] as any)).resolves.toMatchObject({ assetId: '601' });
      await expect(access.validatePrinterAccess('101', ['4', '6'] as any)).rejects.toThrow(ForbiddenException);
      // Backward compatibility for single unit string (Oaxaca)
      await expect(access.validatePrinterAccess('101', '1')).resolves.toMatchObject({ assetId: '101' });
    });

    it('resolveRequestedUnitIds validates optional filter against authorized units', () => {
      const access = new PrintersAccessService({} as any);
      const user: any = { unitId: '4', unitIds: ['4', '6'] };

      expect((access as any).resolveRequestedUnitIds(user)).toEqual(['4', '6']);
      expect((access as any).resolveRequestedUnitIds(user, 'all')).toEqual(['4', '6']);
      expect((access as any).resolveRequestedUnitIds(user, '6')).toEqual(['6']);
      expect(() => (access as any).resolveRequestedUnitIds(user, '1')).toThrow(ForbiddenException);
    });
  });

  describe('PrintersController fixes areaId -> unitId and scopes Excel upload', () => {
    it('passes authorized unitIds (NOT user.areaId) on :id/* endpoints even when departmentId !== unitId', async () => {
      const statsService: any = {
        getPrinterHistory: jest.fn().mockResolvedValue([]),
        getMonthlyStats: jest.fn().mockResolvedValue([]),
        getPrinterYearlySummary: jest.fn().mockResolvedValue({}),
        getPrinterComparison: jest.fn().mockResolvedValue([]),
        getTonerHistory: jest.fn().mockResolvedValue([]),
      };
      const excelService: any = {
        processExcelHistory: jest.fn().mockResolvedValue({ processed: 1, errors: [] }),
      };
      const controller = new PrintersController(
        {} as any,
        excelService,
        statsService,
        {} as any,
        {} as any,
      );

      const user: any = {
        sub: 'u-5',
        email: 'lgutierrez@alimentacionbienestar.gob.mx',
        role: 'admin',
        areaId: '999', // departmentId != unitId (previously caused 403!)
        departmentId: '999',
        unitId: '4',
        unitIds: ['4', '6'],
      };

      await controller.getHistory(user, '601');
      await controller.getMonthlyStats(user, '601');
      await controller.getYearlySummary(user, '601', 2026);
      await controller.getComparison(user, '601', '3');
      await controller.getTonerHistory(user, '601');

      expect(statsService.getPrinterHistory).toHaveBeenCalledWith('601', ['4', '6'], expect.any(Object));
      expect(statsService.getMonthlyStats).toHaveBeenCalledWith('601', ['4', '6']);
      expect(statsService.getPrinterYearlySummary).toHaveBeenCalledWith('601', ['4', '6'], 2026);
      expect(statsService.getPrinterComparison).toHaveBeenCalledWith('601', ['4', '6'], 3);
      expect(statsService.getTonerHistory).toHaveBeenCalledWith('601', ['4', '6']);

      await (controller as any).uploadHistory(
        user,
        { buffer: Buffer.from('x') } as any,
        '2026',
        '12',
        '6',
      );
      expect(excelService.processExcelHistory).toHaveBeenCalledWith(
        expect.any(Buffer),
        2026,
        12,
        ['6'],
      );
    });

    it('requestConsumables resolves technician email using the target printer unitId (CONSTITUTION P7)', async () => {
      const printersService: any = {
        getPrinterById: jest.fn().mockResolvedValue({
          id: '101',
          ipAddress: '10.101.21.50',
          unitId: '1', // Oaxaca printer
        }),
        getUnitTechnicianEmail: jest.fn().mockResolvedValue({
          email: 'farmengol@alimentacionbienestar.gob.mx',
          name: 'Oaxaca Tech',
        }),
      };
      const reportsConsumablesService: any = {
        sendConsumableRequest: jest.fn().mockResolvedValue({ success: true }),
      };
      const controller = new PrintersController(
        printersService,
        {} as any,
        {} as any,
        {} as any,
        reportsConsumablesService,
      );

      const superAdmin: any = {
        sub: 'u-1',
        email: 'admin@admin.com',
        role: 'super_admin',
        unitId: '1',
        unitIds: ['1', '4', '6'],
      };

      await controller.requestConsumables(superAdmin, '101', '');

      expect(printersService.getUnitTechnicianEmail).toHaveBeenCalledWith(['1']);
      expect(reportsConsumablesService.sendConsumableRequest).toHaveBeenCalledWith(
        '101',
        '10.101.21.50',
        'farmengol@alimentacionbienestar.gob.mx',
      );
    });
  });

  describe('PrintersExcelService.processExcelHistory unit scoping', () => {
    it('filters IP lookup by unit_id and excludes BAJA to prevent cross-region IP collisions', async () => {
      const printerQb: any = {
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          { assetId: '601', ipPrinter: '10.101.14.10', unitId: '6' },
        ]),
      };
      const printerRepo: any = {
        createQueryBuilder: jest.fn(() => printerQb),
      };
      const statQb: any = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      };
      const statRepo: any = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((v) => ({ ...v })),
        save: jest.fn(async (v) => v),
        createQueryBuilder: jest.fn(() => statQb),
      };

      const excelService = new PrintersExcelService(printerRepo, statRepo);
      const buf = await createExcelBuf([
        ['ip', 'dic-26', '', '', ''],
        ['', 'impresiones', 'copia', 'total', 'mensual'],
        ['10.101.14.10', 100, 20, 120, 120],
      ]);

      await (excelService as any).processExcelHistory(buf, 2026, 12, ['6']);

      expect(printerQb.innerJoin).toHaveBeenCalledWith('printer.asset', 'asset');
      expect(printerQb.andWhere).toHaveBeenCalledWith(
        "UPPER(COALESCE(asset.estado, '')) <> 'BAJA'",
      );
      expect(printerQb.andWhere).toHaveBeenCalledWith(
        'printer.unitId = :unitId',
        { unitId: '6' },
      );
    });
  });
});
