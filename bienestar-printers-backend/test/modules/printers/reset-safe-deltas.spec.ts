jest.mock('p-limit', () => () => (fn: () => unknown) => fn());
jest.mock('puppeteer', () => ({ launch: jest.fn() }));

import { SnmpService } from '../../../src/modules/snmp/snmp.service';
import { PrintersStatsService } from '../../../src/modules/printers/printers-stats.service';

describe('P1-T3: Reset-safe monthly deltas on hardware replacement / counter reset', () => {
  describe('SnmpService.processMonthlyClosing', () => {
    const buildSnmp = (lastStat: any) => {
      const statQb: any = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(lastStat),
      };
      const printerMonthlyStatRepo: any = {
        findOne: jest.fn().mockResolvedValue(null),
        createQueryBuilder: jest.fn().mockReturnValue(statQb),
        create: jest.fn((v) => ({ ...v })),
        save: jest.fn().mockImplementation(async (s) => s),
      };
      const service = new SnmpService(
        {} as any,
        printerMonthlyStatRepo,
        {} as any,
        {} as any,
        { get: jest.fn(() => undefined) } as any,
        { emit: jest.fn() } as any,
      );
      return { service, printerMonthlyStatRepo };
    };

    it('registers post-replacement consumption (currentTotal) when currentTotal < lastReading', async () => {
      // Lexmark retired at ~250,000 pages; replaced by new Kyocera with 1,240 pages on same asset_id
      const { service, printerMonthlyStatRepo } = buildSnmp({
        printTotalReading: '250000',
        printOnlyReading: '200000',
        copyReading: '50000',
      });

      const printer: any = {
        assetId: '412',
        totalPagesPrinted: '1240',
        printOnlyPages: '900',
        copyPages: '340',
      };

      await (service as any).processMonthlyClosing(printer, new Date('2026-12-18T15:00:00Z'), true);

      expect(printerMonthlyStatRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          assetId: '412',
          printTotalDelta: '1240',
          printOnlyDelta: '900',
          copyDelta: '340',
          printTotalReading: '1240',
          printOnlyReading: '900',
          copyReading: '340',
        }),
      );
    });

    it('keeps normal subtraction delta when currentTotal >= lastReading', async () => {
      const { service, printerMonthlyStatRepo } = buildSnmp({
        printTotalReading: '10000',
        printOnlyReading: '8000',
        copyReading: '2000',
      });

      const printer: any = {
        assetId: '413',
        totalPagesPrinted: '11500',
        printOnlyPages: '9100',
        copyPages: '2400',
      };

      await (service as any).processMonthlyClosing(printer, new Date('2026-12-18T15:00:00Z'), true);

      expect(printerMonthlyStatRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          assetId: '413',
          printTotalDelta: '1500',
          printOnlyDelta: '1100',
          copyDelta: '400',
        }),
      );
    });
  });

  describe('PrintersStatsService live monthly delta projections', () => {
    it('projects post-replacement consumption in getPrinterHistory and getMonthlyStats when counter reset', async () => {
      const accessService: any = { validatePrinterAccess: jest.fn().mockResolvedValue({}) };
      const printersRepository: any = {
        getPrinterHistoryQuery: jest.fn().mockResolvedValue([]),
        getPrinterByIdQuery: jest.fn().mockResolvedValue({
          assetId: '412',
          totalPagesPrinted: '1240',
          printOnlyPages: '900',
          copyPages: '340',
        }),
      };
      const statQb: any = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        addGroupBy: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([]),
      };
      const monthlyStatRepo: any = {
        findOne: jest.fn().mockResolvedValue({
          assetId: '412',
          printTotalReading: '250000',
          printOnlyReading: '200000',
          copyReading: '50000',
        }),
        createQueryBuilder: jest.fn().mockReturnValue(statQb),
      };

      const statsService = new PrintersStatsService(
        accessService,
        printersRepository,
        {} as any,
        monthlyStatRepo,
        {} as any,
        {} as any,
      );

      const history = await statsService.getPrinterHistory('412', '4', {});
      expect(history).toHaveLength(1);
      expect(history[0].print_total).toBe(1240);

      const monthly = await statsService.getMonthlyStats('412', '4');
      expect(monthly).toHaveLength(1);
      expect(monthly[0].totalImpressions).toBe(1240);
      expect(monthly[0].printOnly).toBe(900);
      expect(monthly[0].copies).toBe(340);
    });

    it('uses reset-safe SQL CASE in getUnitHistory and getUnitCombinedTopConsumers', async () => {
      const printerQb: any = {
        innerJoin: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        addGroupBy: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ total: 1240 }),
        getRawMany: jest.fn().mockResolvedValue([]),
      };

      const statsService = new PrintersStatsService(
        {} as any,
        { getUnitHistoryQuery: jest.fn().mockResolvedValue([]) } as any,
        { createQueryBuilder: jest.fn().mockReturnValue(printerQb) } as any,
        {} as any,
        {} as any,
        {} as any,
      );

      const now = new Date();
      await statsService.getUnitHistory('4', now.getFullYear(), now.getMonth() + 1);
      const selectCalls = printerQb.select.mock.calls.map(([sql]: [string]) => sql).join(' ');
      expect(selectCalls).toMatch(/<\s*s\.print_total_reading/i);

      printerQb.addSelect.mockClear();
      await statsService.getUnitCombinedTopConsumers('4');
      const addSelectCalls = printerQb.addSelect.mock.calls.map(([sql]: [string]) => sql).join(' ');
      expect(addSelectCalls).toMatch(/<\s*prevstats\.print_total_reading/i);
    });
  });
});
