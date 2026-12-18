import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import * as ExcelJS from 'exceljs';
import { Printer } from './entities/printer.entity';
import { PrinterMonthlyStat } from './entities/printer-monthly-stat.entity';
import { normalizeUnitIds, type UnitScope } from '../../common/utils/unit-scope';

/**
 * @description Define los tipos de datos permitidos en una celda de Excel histórica.
 */
export type ExcelCell = string | number | boolean | Date | null | undefined;

/**
 * @description Estructura de fila representando un arreglo de celdas.
 */
export type ExcelRow = ExcelCell[];

/**
 * @class PrintersExcelService
 * @description Motor especializado en la ingesta y exportación de datos mediante Excel (ExcelJS).
 * Implementa la lógica de detección de formatos y cálculo de deltas históricos.
 */
@Injectable()
export class PrintersExcelService {
  private readonly logger = new Logger(PrintersExcelService.name);

  constructor(
    @InjectRepository(Printer)
    private readonly printerRepository: Repository<Printer>,
    @InjectRepository(PrinterMonthlyStat)
    private readonly printerMonthlyStatRepository: Repository<PrinterMonthlyStat>,
  ) {}

  /**
   * @method processExcelHistory
   * @description Procesa un archivo Excel para cargar historial de impresiones.
   */
  async processExcelHistory(
    buffer: Buffer,
    year: number,
    month: number,
    unitScope?: UnitScope,
  ) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const sheet = workbook.worksheets[0];
    if (!sheet) {
      throw new BadRequestException('El archivo Excel no contiene hojas.');
    }

    const rawData: ExcelRow[] = [];
    sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const values = row.values as ExcelCell[];
      // ExcelJS usa índice 1-based en row.values[0] = undefined
      const cells: ExcelRow = Array.isArray(values) ? values.slice(1) : [];
      rawData[rowNumber - 1] = cells;
    });

    let ipColIndex = -1;
    let headerRowIndex = -1;

    for (let i = 0; i < Math.min(rawData.length, 10); i++) {
      const row = rawData[i];
      if (!row) continue;
      const index = row.findIndex(
        (cell) => cell?.toString().trim().toLowerCase() === 'ip',
      );
      if (index !== -1) {
        ipColIndex = index;
        headerRowIndex = i;
        break;
      }
    }

    if (headerRowIndex === -1) {
      throw new BadRequestException('No se encontró la columna "ip" en el archivo.');
    }

    const headerRow = rawData[headerRowIndex];
    const prevRow = headerRowIndex > 0 ? rawData[headerRowIndex - 1] : [];
    const nextRow = headerRowIndex + 1 < rawData.length ? rawData[headerRowIndex + 1] : [];

    let monthGroups: { startCol: number; month: number; year: number }[] = [];

    const possibleRows = [prevRow, headerRow];
    for (const pRow of possibleRows) {
      if (!pRow) continue;
      for (let j = 0; j < pRow.length; j++) {
        const cell = pRow[j];
        if (cell !== undefined && cell !== null && cell !== '') {
          const parsed = this.parseMonthAndYear(cell);
          if (parsed) {
            if (!monthGroups.some((mg) => mg.startCol === j)) {
              monthGroups.push({ startCol: j, month: parsed.month, year: parsed.year });
            }
          }
        }
      }
    }

    monthGroups = monthGroups.sort((a, b) =>
      a.year !== b.year ? a.year - b.year : a.month - b.month,
    );

    const results = { processed: 0, errors: [] as string[] };
    let dataStartRow = headerRowIndex + 1;
    if (
      nextRow.some(
        (c) =>
          c?.toString().toLowerCase().includes('impresiones') ||
          c?.toString().toLowerCase().includes('mensual'),
      )
    ) {
      dataStartRow = headerRowIndex + 2;
    }

    // Primera pasada: recolectar IPs válidas y precargar impresoras (evita N+1)
    const rowIps: { rowIndex: number; ip: string }[] = [];
    for (let i = dataStartRow; i < rawData.length; i++) {
      const row = rawData[i];
      if (!row || !row[ipColIndex]) continue;
      const ip = row[ipColIndex]!.toString().trim();
      if (!ip || ip.toLowerCase() === 'ip' || ip.toLowerCase() === 'total') continue;
      rowIps.push({ rowIndex: i, ip });
    }

    const uniqueIps = [...new Set(rowIps.map((r) => r.ip))];
    const unitIds = normalizeUnitIds(unitScope);

    let printers: Printer[] = [];
    if (uniqueIps.length > 0) {
      const qb = this.printerRepository
        .createQueryBuilder('printer')
        .innerJoin('printer.asset', 'asset')
        .where('printer.ipPrinter IN (:...ips)', { ips: uniqueIps })
        .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'");

      if (unitIds.length === 1) {
        qb.andWhere('printer.unitId = :unitId', { unitId: unitIds[0] });
      } else if (unitIds.length > 1) {
        qb.andWhere('printer.unitId IN (:...unitIds)', { unitIds });
      }

      printers = await qb.getMany();
    }
    const printerByIp = new Map(printers.map((p) => [p.ipPrinter, p]));

    for (const { rowIndex, ip } of rowIps) {
      const row = rawData[rowIndex];
      const printer = printerByIp.get(ip);
      if (!printer) {
        if (ip.includes('.') || ip.length > 3) results.errors.push(`IP ${ip} no encontrada.`);
        continue;
      }

      if (monthGroups.length > 0) {
        let prevReadings: PrinterMonthlyStat | null = null;
        for (const group of monthGroups) {
          const impresiones = Number(row[group.startCol]) || 0;
          const copia = Number(row[group.startCol + 1]) || 0;
          const total = Number(row[group.startCol + 2]) || 0;
          const mensual = Number(row[group.startCol + 3]) || 0;

          if (total > 0 || impresiones > 0 || copia > 0 || mensual > 0) {
            prevReadings = await this.upsertStatWithCalculations(
              printer.assetId,
              group.year,
              group.month,
              { impresiones, copia, total, mensual },
              prevReadings,
            );
            results.processed++;
          }
        }
      } else {
        const rowDataMap: Record<string, any> = {};
        headerRow.forEach((h, idx) => {
          if (h) rowDataMap[h.toString().toLowerCase()] = row[idx];
        });

        const monthRaw =
          rowDataMap['mes'] || rowDataMap['month'] || rowDataMap['pasa_mes'];
        const rowMonth = monthRaw ? this.parseMonthName(monthRaw.toString()) : null;
        const rowYear = parseInt(
          rowDataMap['año'] || rowDataMap['anio'] || rowDataMap['year'],
        );

        if (rowYear && rowMonth) {
          await this.upsertStatWithCalculations(printer.assetId, rowYear, rowMonth, {
            impresiones: Number(rowDataMap['impresiones']) || 0,
            copia: Number(rowDataMap['copia']) || 0,
            total: Number(rowDataMap['total']) || 0,
            mensual: Number(rowDataMap['mensual']) || 0,
          });
          results.processed++;
        }
      }
    }

    // year/month del request se conservan por compatibilidad de firma (plantillas anuales)
    void year;
    void month;
    return results;
  }

  /**
   * @method getExcelTemplate
   * @description Genera un Buffer con la plantilla de Excel para carga masiva.
   */
  async getExcelTemplate(year: number, userUnitScope: UnitScope): Promise<Buffer> {
    const unitIds = normalizeUnitIds(userUnitScope);
    const qb = this.printerRepository
      .createQueryBuilder('printer')
      .innerJoin('printer.asset', 'asset');

    if (unitIds.length === 1) {
      qb.where('printer.unitId = :unitId', { unitId: unitIds[0] });
    } else {
      qb.where('printer.unitId IN (:...unitIds)', { unitIds });
    }

    const printers = await qb
      .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
      .orderBy('printer.namePrinter', 'ASC')
      .getMany();

    const monthShortNames = [
      'ene', 'feb', 'mar', 'abr', 'may', 'jun',
      'jul', 'ago', 'sep', 'oct', 'nov', 'dic',
    ];
    const yearSuffix = year.toString().slice(-2);

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(`SMIAB-${year}`);

    const headerRow = sheet.getRow(1);
    headerRow.getCell(1).value = 'ip';
    const subHeaderRow = sheet.getRow(2);

    monthShortNames.forEach((m, i) => {
      const startCol = i * 4 + 2;
      headerRow.getCell(startCol).value = `${m}-${yearSuffix}`;
      sheet.mergeCells(1, startCol, 1, startCol + 3);
      subHeaderRow.getCell(startCol).value = 'impresiones';
      subHeaderRow.getCell(startCol + 1).value = 'copia';
      subHeaderRow.getCell(startCol + 2).value = 'total';
      subHeaderRow.getCell(startCol + 3).value = 'mensual';
    });

    printers.forEach((p, idx) => {
      const row = sheet.getRow(idx + 3);
      row.getCell(1).value = p.ipPrinter;
      for (let c = 0; c < 12 * 4; c++) {
        row.getCell(c + 2).value = 0;
      }
    });

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  private async upsertStatWithCalculations(
    assetId: string,
    year: number,
    month: number,
    data: { impresiones: number; copia: number; total: number; mensual: number },
    prevReadingsCache?: PrinterMonthlyStat | null,
  ) {
    let stat = await this.printerMonthlyStatRepository.findOne({
      where: { assetId, year, month },
    });
    if (!stat) {
      stat = this.printerMonthlyStatRepository.create({ assetId, year, month });
    }

    let prev = prevReadingsCache || null;
    if (!prev) {
      prev = await this.printerMonthlyStatRepository
        .createQueryBuilder('s')
        .where('s.asset_id = :assetId', { assetId })
        .andWhere('(s.year < :year OR (s.year = :year AND s.month < :month))', {
          year,
          month,
        })
        .orderBy('s.year', 'DESC')
        .addOrderBy('s.month', 'DESC')
        .getOne();
    }

    if (prev && Number(prev.printTotalReading) > 0) {
      const prevTotal = Number(prev.printTotalReading);
      const prevOnly = Number(prev.printOnlyReading);
      const prevCopy = Number(prev.copyReading);

      let pDelta = data.impresiones - prevOnly;
      let cDelta = data.copia - prevCopy;
      let tDelta = data.total - prevTotal;

      if (tDelta < 0) {
        this.logger.warn(
          `Reseteo detectado en IP/Activo ${assetId} en ${month}/${year}. Contador bajó de ${prevTotal} a ${data.total}`,
        );
        tDelta = data.mensual || data.total;
        pDelta = data.impresiones;
        cDelta = data.copia;
      }

      if (data.mensual > 0 && data.mensual < tDelta) {
        tDelta = data.mensual;
      }

      stat.printTotalDelta = Math.max(0, tDelta).toString();
      stat.printOnlyDelta = Math.max(0, pDelta).toString();
      stat.copyDelta = Math.max(0, cDelta).toString();
    } else {
      const tDelta = data.mensual || data.total;
      stat.printTotalDelta = tDelta.toString();

      if (data.total > 0) {
        const ratio = data.impresiones / data.total;
        stat.printOnlyDelta = Math.round(tDelta * ratio).toString();
        stat.copyDelta = (tDelta - Number(stat.printOnlyDelta)).toString();
      } else {
        stat.printOnlyDelta = tDelta.toString();
        stat.copyDelta = '0';
      }
    }

    stat.printTotalReading = data.total.toString();
    stat.printOnlyReading = data.impresiones.toString();
    stat.copyReading = data.copia.toString();

    return await this.printerMonthlyStatRepository.save(stat);
  }

  private parseMonthAndYear(cell: unknown): { month: number; year: number } | null {
    if (!cell) return null;

    if (cell instanceof Date) {
      return { month: cell.getUTCMonth() + 1, year: cell.getUTCFullYear() };
    }

    if (typeof cell === 'number' && cell > 40000) {
      // Serial date Excel (días desde 1899-12-30)
      const excelEpoch = Date.UTC(1899, 11, 30);
      const d = new Date(excelEpoch + cell * 86400000);
      if (!isNaN(d.getTime())) {
        return { month: d.getUTCMonth() + 1, year: d.getUTCFullYear() };
      }
    }

    const text = cell.toString().trim().toLowerCase();
    const match = text.match(/^([a-zñ0-9]{1,10})[-/\s]+(\d{2,4})$/);
    if (match) {
      const month =
        this.parseMonthName(match[1]) ||
        (parseInt(match[1]) >= 1 && parseInt(match[1]) <= 12
          ? parseInt(match[1])
          : null);
      let y = parseInt(match[2]);
      if (y < 100) y += 2000;
      if (month && y) return { month, year: y };
    }
    return null;
  }

  private parseMonthName(name: string): number | null {
    const months: Record<string, number> = {
      enero: 1, ene: 1, january: 1, jan: 1,
      febrero: 2, feb: 2, february: 2,
      marzo: 3, mar: 3, march: 3,
      abril: 4, abr: 4, april: 4, apr: 4,
      mayo: 5, may: 5,
      junio: 6, jun: 6, june: 6,
      julio: 7, jul: 7, july: 7,
      agosto: 8, ago: 8, august: 8, aug: 8,
      septiembre: 9, sep: 9, september: 9,
      octubre: 10, oct: 10, october: 10,
      noviembre: 11, nov: 11, november: 11,
      diciembre: 12, dic: 12, december: 12, dec: 12,
    };
    return months[name.trim().toLowerCase()] || null;
  }
}
