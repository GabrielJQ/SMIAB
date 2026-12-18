import { Injectable, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThanOrEqual } from 'typeorm';
import { Printer } from './entities/printer.entity';
import { PrinterMonthlyStat } from './entities/printer-monthly-stat.entity';
import { PrinterStatusLog } from './entities/printer-status-log.entity';
import { PrinterTonerChange } from '../toners/entities/printer-toner-change.entity';
import { Alert } from './entities/alert.entity';
import { PrintersAccessService } from './printers-access.service';

// Queries / DTOs
import { PrintersRepository } from './repositories/printers.repository';
import { PrinterHistoryDto } from './dto/printer-history.dto';
import { PrinterYearlySummaryDto } from './dto/printer-yearly-summary.dto';
import { PrinterComparisonDto } from './dto/printer-comparison.dto';
import { getMexicoCityDate } from '../../common/utils/mexico-time';
import { normalizeUnitIds, type UnitScope } from '../../common/utils/unit-scope';

@Injectable()
export class PrintersStatsService {
  constructor(
    private readonly accessService: PrintersAccessService,
    private readonly printersRepository: PrintersRepository,
    @InjectRepository(Printer)
    private readonly printerRepository: Repository<Printer>,
    @InjectRepository(PrinterMonthlyStat)
    private readonly printerMonthlyStatRepository: Repository<PrinterMonthlyStat>,
    @InjectRepository(PrinterStatusLog)
    private readonly printerStatusLogRepository: Repository<PrinterStatusLog>,
    @InjectRepository(Alert)
    private readonly alertRepository: Repository<Alert>,
  ) {}

  private static buildResetSafeDeltaSql(printerAlias: string, statAlias: string): string {
    return `CASE WHEN ${statAlias}.print_total_reading IS NULL THEN 0 WHEN ${printerAlias}.total_pages_printed::bigint < ${statAlias}.print_total_reading::bigint THEN ${printerAlias}.total_pages_printed::bigint ELSE (${printerAlias}.total_pages_printed::bigint - ${statAlias}.print_total_reading::bigint) END`;
  }

  private computeResetSafeDeltas(
    printer: Pick<Printer, 'totalPagesPrinted' | 'printOnlyPages' | 'copyPages'>,
    lastClosure: Pick<PrinterMonthlyStat, 'printTotalReading'>,
  ): { totalDelta: number; printDelta: number; copyDelta: number } {
    const currentTotal = Number(printer.totalPagesPrinted || 0);
    const lastTotal = Number(lastClosure.printTotalReading || 0);
    if (!Number.isFinite(currentTotal) || currentTotal <= 0) {
      return { totalDelta: 0, printDelta: 0, copyDelta: 0 };
    }

    if (lastTotal > 0 && currentTotal < lastTotal) {
      const currentPrint = Math.max(Number(printer.printOnlyPages || 0), 0);
      const currentCopy = Math.max(Number(printer.copyPages || 0), 0);
      if (currentPrint > 0 || currentCopy > 0) {
        return {
          totalDelta: currentTotal,
          printDelta: currentPrint,
          copyDelta: currentCopy,
        };
      }
      return { totalDelta: currentTotal, printDelta: currentTotal, copyDelta: 0 };
    }

    const totalDelta = Math.max(currentTotal - lastTotal, 0);
    return { totalDelta, printDelta: totalDelta, copyDelta: 0 };
  }

  async getPrinterHistory(
    printerId: string,
    userUnitScope: UnitScope,
    filters: { startYear?: number; startMonth?: number; endYear?: number; endMonth?: number },
  ) {
    await this.accessService.validatePrinterAccess(printerId, userUnitScope);

    const rows = await this.printersRepository.getPrinterHistoryQuery({ printerId, ...filters });

    const today = new Date();
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth() + 1;

    const isCurrentInYearRange = (!filters.startYear || currentYear >= filters.startYear) && 
                                  (!filters.endYear || currentYear <= filters.endYear);
    
    if (isCurrentInYearRange && !rows.some(r => r.year === currentYear && r.month === currentMonth)) {
        const printer = await this.printersRepository.getPrinterByIdQuery(printerId);
        if (printer && Number(printer.totalPagesPrinted) > 0) {
            let prevM = currentMonth - 1, prevY = currentYear;
            if (prevM === 0) { prevM = 12; prevY = currentYear - 1; }

            const lastClosure = await this.printerMonthlyStatRepository.findOne({
                where: { assetId: printerId, year: prevY, month: prevM }
            });

            if (lastClosure) {
                const { totalDelta, printDelta, copyDelta } = this.computeResetSafeDeltas(printer, lastClosure);
                if (totalDelta > 0) {
                    rows.push({
                        year: currentYear, month: currentMonth,
                        printTotalDelta: totalDelta.toString(), printOnlyDelta: printDelta.toString(), copyDelta: copyDelta.toString()
                    } as any);
                }
            }
        }
    }
    return rows.map((row) => new PrinterHistoryDto(row));
  }

  async getMonthlyStats(printerId: string, userUnitScope: UnitScope) {
    await this.accessService.validatePrinterAccess(printerId, userUnitScope);

    const rawData = await this.printerMonthlyStatRepository
      .createQueryBuilder('stats')
      .select('stats.year', 'year')
      .addSelect('stats.month', 'month')
      .addSelect('CAST(SUM(stats.print_total_delta) AS INTEGER)', 'totalImpressions')
      .addSelect('CAST(SUM(stats.print_only_delta) AS INTEGER)', 'printOnly')
      .addSelect('CAST(SUM(stats.copy_delta) AS INTEGER)', 'copies')
      .addSelect((subQuery) => {
        return subQuery
          .select('CAST(COUNT(toner.id) AS INTEGER)', 'count')
          .from(PrinterTonerChange, 'toner')
          .where('toner.asset_id = stats.asset_id')
          .andWhere('EXTRACT(YEAR FROM toner.changed_at) = stats.year')
          .andWhere('EXTRACT(MONTH FROM toner.changed_at) = stats.month');
      }, 'tonerChanges')
      .where('stats.asset_id = :printerId', { printerId })
      .groupBy('stats.year').addGroupBy('stats.month').addGroupBy('stats.asset_id')
      .orderBy('stats.year', 'ASC').addOrderBy('stats.month', 'ASC')
      .getRawMany();

    const formattedData = rawData.map((row) => ({
      year: Number(row.year), month: Number(row.month),
      totalImpressions: Number(row.totalImpressions || 0),
      printOnly: Number(row.printOnly || 0), copies: Number(row.copies || 0),
      tonerChanges: Number(row.tonerChanges || 0),
    }));

    const today = new Date(), currentYear = today.getFullYear(), currentMonth = today.getMonth() + 1;

    if (!formattedData.some(d => d.year === currentYear && d.month === currentMonth)) {
        const printer = await this.printersRepository.getPrinterByIdQuery(printerId);
        if (printer && Number(printer.totalPagesPrinted) > 0) {
            let prevM = currentMonth - 1, prevY = currentYear;
            if (prevM === 0) { prevM = 12; prevY = currentYear - 1; }
            const lastClosure = await this.printerMonthlyStatRepository.findOne({
                where: { assetId: printerId, year: prevY, month: prevM }
            });
            if (lastClosure) {
                const { totalDelta, printDelta, copyDelta } = this.computeResetSafeDeltas(printer, lastClosure);
                if (totalDelta > 0) {
                    formattedData.push({
                        year: currentYear, month: currentMonth,
                        totalImpressions: totalDelta, printOnly: printDelta, copies: copyDelta, tonerChanges: 0,
                    });
                }
            }
        }
    }
    return formattedData;
  }

  async getPrinterYearlySummary(printerId: string, userUnitScope: UnitScope, year: number) {
    await this.accessService.validatePrinterAccess(printerId, userUnitScope);
    const rows = await this.printersRepository.getPrinterYearlySummaryQuery(printerId, year);
    return new PrinterYearlySummaryDto(year, rows);
  }

  async getPrinterComparison(printerId: string, userUnitScope: UnitScope, months: number) {
    await this.accessService.validatePrinterAccess(printerId, userUnitScope);
    const rows = await this.printersRepository.getPrinterComparisonQuery(printerId, months);
    return rows.map((row) => new PrinterComparisonDto(row));
  }

  async getUnitHistory(userUnitScope: UnitScope, year: number, month: number) {
    const unitIds = normalizeUnitIds(userUnitScope);
    if (unitIds.length === 0) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    const rows = await this.printersRepository.getUnitHistoryQuery(unitIds, year, month);
    const today = new Date(), currentYear = today.getFullYear(), currentMonth = today.getMonth() + 1;

    if (year === currentYear && month >= currentMonth && !rows.some(r => r.month === currentMonth)) {
        let prevM = currentMonth - 1, prevY = currentYear;
        if (prevM === 0) { prevM = 12; prevY = currentYear - 1; }
        const deltaExpr = PrintersStatsService.buildResetSafeDeltaSql('p', 's');
        const dynamicQb = this.printerRepository.createQueryBuilder('p')
            .innerJoin('p.asset', 'asset')
            .leftJoin('p.monthlyStats', 's', 's.year = :prevY AND s.month = :prevM', { prevY, prevM })
            .select(`SUM(${deltaExpr})`, 'total');

        if (unitIds.length === 1) {
          dynamicQb.where('p.unit_id = :unitId', { unitId: unitIds[0] });
        } else {
          dynamicQb.where('p.unit_id IN (:...unitIds)', { unitIds });
        }

        const dynamicSum = await dynamicQb
            .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
            .andWhere(`${deltaExpr} > 10`)
            .getRawOne();

        const totalValue = Number(dynamicSum?.total || 0);
        if (totalValue > 0) {
            rows.push({ year: currentYear, month: currentMonth, print_total: totalValue, print_only: totalValue, copies: 0 } as any);
        }
    }
    return rows;
  }

  async getUnitTonerStats(userUnitScope: UnitScope, year: number, month: number) {
    const unitIds = normalizeUnitIds(userUnitScope);
    if (unitIds.length === 0) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    const qb = this.printerRepository.manager.createQueryBuilder(PrinterTonerChange, 'toner')
      .innerJoin('toner.printer', 'printer')
      .innerJoin('printer.asset', 'asset')
      .select('EXTRACT(YEAR FROM toner.changed_at)', 'year').addSelect('EXTRACT(MONTH FROM toner.changed_at)', 'month')
      .addSelect('CAST(COUNT(toner.id) AS INTEGER)', 'changes');

    if (unitIds.length === 1) {
      qb.where('printer.unit_id = :unitId', { unitId: unitIds[0] });
    } else {
      qb.where('printer.unit_id IN (:...unitIds)', { unitIds });
    }

    const rawData = await qb
      .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
      .andWhere('EXTRACT(YEAR FROM toner.changed_at) = :year', { year })
      .andWhere('EXTRACT(MONTH FROM toner.changed_at) <= :month', { month })
      .groupBy('EXTRACT(YEAR FROM toner.changed_at)').addGroupBy('EXTRACT(MONTH FROM toner.changed_at)')
      .orderBy('EXTRACT(YEAR FROM toner.changed_at)', 'ASC').addOrderBy('EXTRACT(MONTH FROM toner.changed_at)', 'ASC')
      .getRawMany();

    return rawData.map((row) => ({ year: Number(row.year), month: Number(row.month), changes: Number(row.changes || 0) }));
  }

  async getUnitTopPrintConsumers(userUnitScope: UnitScope, year: number, month: number) {
    const unitIds = normalizeUnitIds(userUnitScope);
    if (unitIds.length === 0) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    const statQb = this.printerMonthlyStatRepository.createQueryBuilder('stats')
      .innerJoin('stats.printer', 'printer')
      .innerJoin('printer.asset', 'asset')
      .select('printer.assetId', 'printerId').addSelect('printer.namePrinter', 'name')
      .addSelect('CAST(SUM(stats.print_total_delta) AS INTEGER)', 'totalImpressions');

    if (unitIds.length === 1) {
      statQb.where('printer.unitId = :unitId', { unitId: unitIds[0] });
    } else {
      statQb.where('printer.unitId IN (:...unitIds)', { unitIds });
    }

    const rawData = await statQb
      .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
      .andWhere('stats.year = :year', { year }).andWhere('stats.month = :month', { month })
      .groupBy('printer.assetId').addGroupBy('printer.namePrinter')
      .orderBy('CAST(SUM(stats.print_total_delta) AS INTEGER)', 'DESC').getRawMany();

    const today = new Date();
    if (rawData.length === 0 && year === today.getFullYear() && month === (today.getMonth() + 1)) {
        let prevM = month - 1, prevY = year; if (prevM === 0) { prevM = 12; prevY = year - 1; }
        const deltaExpr = PrintersStatsService.buildResetSafeDeltaSql('printer', 'prevstats');
        const dynamicQb = this.printerRepository.createQueryBuilder('printer')
          .innerJoin('printer.asset', 'asset')
          .leftJoin('printer.monthlyStats', 'prevstats', 'prevstats.year = :prevY AND prevstats.month = :prevM', { prevY, prevM })
          .select('printer.assetId', 'printerId').addSelect('printer.namePrinter', 'name')
          .addSelect(`CAST(${deltaExpr} AS INTEGER)`, 'totalImpressions');

        if (unitIds.length === 1) {
          dynamicQb.where('printer.unitId = :unitId', { unitId: unitIds[0] });
        } else {
          dynamicQb.where('printer.unitId IN (:...unitIds)', { unitIds });
        }

        const dynamicData = await dynamicQb
          .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
          .orderBy(`CAST(${deltaExpr} AS INTEGER)`, 'DESC')
          .limit(10).getRawMany();

        return dynamicData.map(row => ({ printerId: row.printerId, name: row.name, totalImpressions: Number(row.totalImpressions || 0) }));
    }
    return rawData.map((row) => ({ printerId: row.printerId, name: row.name, totalImpressions: Number(row.totalImpressions || 0) }));
  }

  async getUnitCombinedTopConsumers(userUnitScope: UnitScope) {
    const unitIds = normalizeUnitIds(userUnitScope);
    if (unitIds.length === 0) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    const mxTime = getMexicoCityDate();
    const targetYear = mxTime.getFullYear(), displayMonth = mxTime.getMonth() + 1; 
    let prevM = displayMonth - 1, prevY = targetYear; if (prevM === 0) { prevM = 12; prevY = targetYear - 1; }

    const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const periodLabel = `${monthNames[displayMonth - 1]} ${targetYear}`;

    const deltaExpr = PrintersStatsService.buildResetSafeDeltaSql('printer', 'prevstats');
    const qb = this.printerRepository.createQueryBuilder('printer')
      .innerJoin('printer.asset', 'asset')
      .leftJoin('printer.monthlyStats', 'prevstats', 'prevstats.year = :prevY AND prevstats.month = :prevM', { prevY, prevM })
      .leftJoin('printer.tonerChanges', 'tonerchanges', 'EXTRACT(YEAR FROM tonerchanges.changed_at) = :targetYear AND EXTRACT(MONTH FROM tonerchanges.changed_at) = :displayMonth', { targetYear, displayMonth })
      .select('printer.assetId', 'printerId').addSelect('printer.namePrinter', 'name').addSelect('printer.printerStatus', 'status')
      .addSelect(`CAST(SUM(${deltaExpr}) AS INTEGER)`, 'impressions')
      .addSelect('CAST(COUNT(tonerchanges.id) AS INTEGER)', 'tonerChanges');

    if (unitIds.length === 1) {
      qb.where('printer.unitId = :unitId', { unitId: unitIds[0] });
    } else {
      qb.where('printer.unitId IN (:...unitIds)', { unitIds });
    }

    const rawData = await qb
      .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
      .andWhere(`${deltaExpr} > 10`)
      .groupBy('printer.assetId').addGroupBy('printer.namePrinter').addGroupBy('printer.printerStatus')
      .orderBy(`CAST(SUM(${deltaExpr}) AS INTEGER)`, 'DESC')
      .limit(5).getRawMany();

    return { periodLabel, data: rawData.map((row) => ({ printerId: row.printerId, name: row.name, status: row.status, impressions: Number(row.impressions || 0), tonerChanges: Number(row.tonerChanges || 0) })) };
  }

  async getTonerHistory(printerId: string, userUnitScope: UnitScope) {
    await this.accessService.validatePrinterAccess(printerId, userUnitScope);
    const thirtyDaysAgo = new Date(new Date().getTime() - 30 * 24 * 60 * 60 * 1000);
    const logs = await this.printerStatusLogRepository.find({ where: { printerId, recordedAt: MoreThanOrEqual(thirtyDaysAgo) }, order: { recordedAt: 'ASC' } });

    return logs.map((log) => {
      const d = log.recordedAt;
      return {
        date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        time: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'),
        tonerLevel: log.tonerLevel,
      };
    });
  }

  async getPrintersRequiringAttention(userUnitScope: UnitScope) {
    const unitIds = normalizeUnitIds(userUnitScope);
    if (unitIds.length === 0) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    const qb = this.alertRepository
      .createQueryBuilder('alert')
      .innerJoinAndSelect('alert.printer', 'printer')
      .innerJoin('printer.asset', 'asset')
      .leftJoinAndSelect('printer.department', 'department')
      .where('alert.status = :status', { status: 'PENDING' });

    if (unitIds.length === 1) {
      qb.andWhere('printer.unitId = :unitId', { unitId: unitIds[0] });
    } else {
      qb.andWhere('printer.unitId IN (:...unitIds)', { unitIds });
    }

    const alerts = await qb
      .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
      .orderBy('alert.createdAt', 'DESC')
      .getMany();

    return alerts.map((alert) => ({
      alertId: alert.id, type: alert.type, createdAt: alert.createdAt, metadata: alert.metadata,
      printer: { id: alert.printer.assetId, name: alert.printer.namePrinter, ip: alert.printer.ipPrinter, tonerLevel: alert.printer.tonerLvl, area: alert.printer.department?.areanom || 'Sin Área' },
    }));
  }
}
