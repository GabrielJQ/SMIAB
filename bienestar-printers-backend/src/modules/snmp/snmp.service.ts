import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Printer } from '../printers/entities/printer.entity';
import { PrinterMonthlyStat } from '../printers/entities/printer-monthly-stat.entity';
import { Asset } from '../printers/entities/asset.entity';
import { TelemetryProcessor } from './processors/telemetry.processor';
import { SnmpDriverFactory } from './drivers/snmp-driver.factory';
import { SYS_DESCR_OID, SNMP_DRIVERS_CONFIG } from './constants/oids.constants';
import * as snmp from 'net-snmp';
import pLimit from 'p-limit';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { getMexicoCityDate, MEXICO_CITY_TZ } from '../../common/utils/mexico-time';

/**
 * Servicio encargado de la comunicación y recolección de datos vía SNMP (Simple Network Management Protocol).
 * Actúa como el "Recolector de Telemetría" del sistema SMIAB, gestionando barridos automáticos,
 * detección de cambios de tóner y cierre mensual de contadores.
 */
export interface SweepState {
  running: boolean;
  total: number;
  completed: number;
  updated: number;
  failed: number;
  startedAt: Date | null;
  finishedAt: Date | null;
}

@Injectable()
export class SnmpService implements OnModuleInit {
  private readonly logger = new Logger(SnmpService.name);
  private readonly snmpMode: string;
  private readonly snmpTimeout: number;
  private readonly snmpRetries: number;
  private readonly snmpCommunity: string;
  private readonly snmpAllowedUnitIds: string[];
  private readonly snmpAllowAssetOverwrite: boolean;

  private static readonly GLOBAL_SWEEP_KEY = 'global';

  /**
   * Progreso del barrido en curso particionado por unidad operativa (o 'global').
   * Evita que el barrido de una unidad bloquee o mezcle totales con otra unidad.
   */
  private sweepStates = new Map<string, SweepState>();

  /** Un barrido nunca debería exceder este tiempo; evita quedar "running" tras un reinicio. */
  private static readonly SWEEP_STALE_MS = 10 * 60 * 1000;

  private static createIdleSweepState(): SweepState {
    return {
      running: false,
      total: 0,
      completed: 0,
      updated: 0,
      failed: 0,
      startedAt: null,
      finishedAt: null,
    };
  }

  private static parseUnitIds(raw?: string): string[] {
    if (!raw) return [];
    const seen = new Set<string>();
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed) seen.add(trimmed);
    }
    return Array.from(seen);
  }

  private resolveSweepKey(unitId?: string | string[]): string {
    if (Array.isArray(unitId)) {
      const normalized = Array.from(
        new Set(unitId.map((u) => String(u).trim()).filter(Boolean)),
      ).sort();
      return normalized.length === 1
        ? normalized[0]
        : normalized.length > 1
          ? normalized.join(',')
          : SnmpService.GLOBAL_SWEEP_KEY;
    }
    const trimmed = unitId?.trim();
    return trimmed || SnmpService.GLOBAL_SWEEP_KEY;
  }

  private isUnitAllowed(unitId?: string | null): boolean {
    if (this.snmpAllowedUnitIds.length === 0) return true;
    if (!unitId) return false;
    return this.snmpAllowedUnitIds.includes(String(unitId).trim());
  }

  private intersectAllowedUnits(unitId?: string | string[]): {
    effectiveUnitId?: string | string[];
    requestedUnits: string[];
    blocked: boolean;
  } {
    const requestedUnits = Array.isArray(unitId)
      ? Array.from(new Set(unitId.map((u) => String(u).trim()).filter(Boolean)))
      : unitId?.trim()
        ? [unitId.trim()]
        : [];

    if (this.snmpAllowedUnitIds.length > 0 && requestedUnits.length > 0) {
      const effectiveUnits = requestedUnits.filter((u) => this.isUnitAllowed(u));
      if (effectiveUnits.length === 0) {
        return { requestedUnits, blocked: true };
      }
      return {
        effectiveUnitId: effectiveUnits.length === 1 ? effectiveUnits[0] : effectiveUnits,
        requestedUnits,
        blocked: false,
      };
    }

    return { effectiveUnitId: unitId, requestedUnits, blocked: false };
  }

  public getSweepStatus(unitId?: string | string[]): SweepState {
    const { effectiveUnitId, blocked } = this.intersectAllowedUnits(unitId);
    if (blocked) {
      return SnmpService.createIdleSweepState();
    }
    const key = this.resolveSweepKey(effectiveUnitId);
    const stored = this.sweepStates.get(key);
    const state = stored ? { ...stored } : SnmpService.createIdleSweepState();
    if (
      state.running &&
      state.startedAt &&
      Date.now() - state.startedAt.getTime() > SnmpService.SWEEP_STALE_MS
    ) {
      state.running = false;
    }
    return state;
  }

  private startSweepTracking(total: number, sweepKey: string = SnmpService.GLOBAL_SWEEP_KEY) {
    this.sweepStates.set(sweepKey, {
      running: true,
      total,
      completed: 0,
      updated: 0,
      failed: 0,
      startedAt: new Date(),
      finishedAt: null,
    });
  }

  private trackScanResult(success: boolean, sweepKey: string = SnmpService.GLOBAL_SWEEP_KEY) {
    const state = this.sweepStates.get(sweepKey);
    if (!state || !state.running) return;

    state.completed += 1;
    if (success) state.updated += 1;
    else state.failed += 1;

    if (state.completed >= state.total) {
      state.running = false;
      state.finishedAt = new Date();
      this.logger.log(
        `Barrido finalizado [${sweepKey}]: ${state.updated} actualizadas, ` +
          `${state.failed} sin respuesta de ${state.total}.`,
      );
    }
  }

  constructor(
    @InjectRepository(Printer)
    private readonly printerRepository: Repository<Printer>,
    @InjectRepository(PrinterMonthlyStat)
    private readonly printerMonthlyStatRepository: Repository<PrinterMonthlyStat>,
    @InjectRepository(Asset)
    private readonly assetRepository: Repository<Asset>,
    private readonly telemetryProcessor: TelemetryProcessor,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
  ) {
    this.snmpMode = this.configService.get<string>('SNMP_MODE') || 'simulation';
    this.snmpTimeout = parseInt(this.configService.get<string>('SNMP_TIMEOUT_MS') || '5000', 10);
    this.snmpRetries = parseInt(this.configService.get<string>('SNMP_RETRIES') || '1', 10);
    this.snmpCommunity = this.configService.get<string>('SNMP_COMMUNITY') || 'public';
    this.snmpAllowedUnitIds = SnmpService.parseUnitIds(
      this.configService.get<string>('SNMP_UNIT_IDS'),
    );
    this.snmpAllowAssetOverwrite =
      (this.configService.get<string>('SNMP_ALLOW_ASSET_OVERWRITE') || '').trim().toLowerCase() ===
      'true';
    this.logger.log(
      `SNMP Service initialized in ${this.snmpMode} mode (v2c, timeout=${this.snmpTimeout}ms, retries=${this.snmpRetries}, ` +
        `units=${this.snmpAllowedUnitIds.length > 0 ? this.snmpAllowedUnitIds.join(',') : 'ALL'}, ` +
        `assetOverwrite=${this.snmpAllowAssetOverwrite})`,
    );
  }

  /**
   * Crea una sesión SNMP con parámetros consistentes. Fuerza SNMPv2c de forma
   * explícita: sin este parámetro `net-snmp` usa v1 por defecto, lo que provoca
   * incompatibilidades con OIDs y detección de errores distinta a la sonda de sysDescr.
   */
  private createSnmpSession(ip: string) {
    return snmp.createSession(ip, this.snmpCommunity, {
      version: snmp.Version2c,
      timeout: this.snmpTimeout,
      retries: this.snmpRetries,
    });
  }

  onModuleInit() {
    this.logger.log('Arrancando primera lectura forzada al iniciar el servidor...');
    this.forcePrinterUpdate().catch((err) =>
      this.logger.error('Error in initial SNMP sweep', err),
    );
  }

  private isWorkingDay(mxTime: Date): boolean {
    const day = mxTime.getDay();
    if (day === 0 || day === 6) return false;

    const month = mxTime.getMonth() + 1;
    const dateDay = mxTime.getDate();

    if (month === 1 && dateDay === 1) return false;
    if (month === 5 && dateDay === 1) return false;
    if (month === 9 && dateDay === 16) return false;
    if (month === 12 && dateDay === 25) return false;
    if (month === 10 && dateDay === 1 && (mxTime.getFullYear() - 2024) % 6 === 0) return false;

    if (month === 2 && day === 1 && dateDay <= 7) return false;
    if (month === 3 && day === 1 && dateDay >= 15 && dateDay <= 21) return false;
    if (month === 11 && day === 1 && dateDay >= 15 && dateDay <= 21) return false;

    return true;
  }

  private isWorkingHours(date = new Date()): boolean {
    const mxTime = getMexicoCityDate(date);
    if (!this.isWorkingDay(mxTime)) return false;
    const hour = mxTime.getHours();
    if (hour < 8 || hour >= 16) return false;
    return true;
  }

  /**
   * True solo si `mxTime` es el primer día hábil del mes (lun–vie y no feriado
   * según `isWorkingDay`). Ej.: si el 1 es sábado, el primer hábil puede ser el 3.
   */
  private isFirstWorkingDayOfMonth(mxTime: Date): boolean {
    if (!this.isWorkingDay(mxTime)) return false;

    const year = mxTime.getFullYear();
    const month = mxTime.getMonth();
    const today = mxTime.getDate();

    for (let day = 1; day <= today; day++) {
      const candidate = new Date(year, month, day, 12, 0, 0);
      if (this.isWorkingDay(candidate)) {
        return day === today;
      }
    }
    return false;
  }

  private previousCalendarMonth(mxTime: Date): { year: number; month: number } {
    let year = mxTime.getFullYear();
    let month = mxTime.getMonth() + 1; // 1-12
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
    return { year, month };
  }

  @Cron('0 9 * * *', { timeZone: MEXICO_CITY_TZ })
  async scheduledSweep() {
    if (!this.isWorkingHours()) {
      this.logger.debug('Fuera de horario laboral. Omitiendo barrido SNMP.');
      return;
    }

    const mxTime = getMexicoCityDate();
    const firstWorkingDay = this.isFirstWorkingDayOfMonth(mxTime);

    if (firstWorkingDay) {
      const { year, month } = this.previousCalendarMonth(mxTime);
      this.logger.log(
        `Cierre mensual automático: mes ${year}-${String(month).padStart(2, '0')} (primer día hábil). Barrido SNMP + cierre.`,
      );
      await this.executeSweep(undefined, true, undefined, { forPreviousMonth: true });
      return;
    }

    this.logger.log('Iniciando barrido automático de las 9:00 AM...');
    await this.executeSweep();
  }

  public async forcePrinterUpdate(assetId?: string, unitId?: string | string[]) {
    const unitLabel = Array.isArray(unitId) ? unitId.join(',') : unitId;
    this.logger.log(
      `Barrido manual solicitado. AssetID: ${assetId || 'TODAS'}, Unidad: ${unitLabel || 'TODAS'}`,
    );
    return await this.executeSweep(assetId, false, unitId);
  }

  public async forceMonthlyClosing(assetId?: string, unitId?: string | string[]) {
    const unitLabel = Array.isArray(unitId) ? unitId.join(',') : unitId;
    this.logger.log(
      `Cierre mensual manual solicitado. AssetID: ${assetId || 'TODAS'}, Unidad: ${unitLabel || 'TODAS'}`,
    );
    return await this.executeSweep(assetId, true, unitId);
  }

  private async executeSweep(
    assetId?: string,
    forceClosing: boolean = false,
    unitId?: string | string[],
    options?: { forPreviousMonth?: boolean },
  ) {
    const { effectiveUnitId, requestedUnits, blocked } = this.intersectAllowedUnits(unitId);
    if (blocked) {
      this.logger.warn(
        `Barrido bloqueado: unidad(es) [${requestedUnits.join(',')}] fuera del alcance SNMP_UNIT_IDS=[${this.snmpAllowedUnitIds.join(',')}].`,
      );
      return {
        success: false,
        message: 'La unidad solicitada no está habilitada para barrido SNMP en esta instancia.',
      };
    }
    unitId = effectiveUnitId;

    const sweepKey = this.resolveSweepKey(unitId);

    // Un segundo barrido simultáneo en la misma unidad escanearía las mismas impresoras
    // por duplicado y falsearía los totales de progreso; se reutiliza el que ya está en curso.
    const current = this.getSweepStatus(sweepKey);
    if (current.running) {
      this.logger.warn(`Ya hay un barrido en curso para [${sweepKey}]; se omite el nuevo despacho.`);
      return {
        success: true,
        alreadyRunning: true,
        message: `Ya hay un barrido en curso (${current.completed}/${current.total}).`,
        total: current.total,
      };
    }

    const forPreviousMonth = !!options?.forPreviousMonth;
    const query = this.printerRepository
      .createQueryBuilder('printer')
      .innerJoin('printer.asset', 'asset')
      .where('printer.ip_printer IS NOT NULL')
      .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'");
    if (assetId) query.andWhere('printer.asset_id = :assetId', { assetId });

    if (Array.isArray(unitId) && unitId.length > 0) {
      query.andWhere('printer.unit_id IN (:...unitIds)', { unitIds: unitId });
    } else if (typeof unitId === 'string' && unitId.trim()) {
      query.andWhere('printer.unit_id = :unitId', { unitId: unitId.trim() });
    } else if (this.snmpAllowedUnitIds.length > 0) {
      query.andWhere('printer.unit_id IN (:...allowedUnitIds)', {
        allowedUnitIds: this.snmpAllowedUnitIds,
      });
    }

    const printers = await query.getMany();
    if (printers.length === 0) return { success: false, message: 'No se encontraron impresoras válidas.' };

    this.logger.log(`Iniciando despacho de ${printers.length} tareas de escaneo [${sweepKey}]...`);

    this.startSweepTracking(printers.length, sweepKey);

    // Emitimos eventos para cada impresora para que se procesen de forma asíncrona
    for (const printer of printers) {
      this.eventEmitter.emit('snmp.printer.scan', {
        printerId: printer.assetId,
        forceClosing,
        forPreviousMonth,
        sweepKey,
      });
    }

    return { 
      success: true, 
      message: `Barrido iniciado para ${printers.length} impresoras. Los resultados se procesarán en segundo plano.`,
      total: printers.length,
      dispatched: printers.length,
      async: true,
    };
  }

  private readonly scanLimit = pLimit(5); // Límite de concurrencia para el escaneo real

  @OnEvent('snmp.printer.scan', { async: true })
  async handlePrinterScanEvent(payload: {
    printerId: string;
    forceClosing: boolean;
    forPreviousMonth?: boolean;
    sweepKey?: string;
  }) {
    const {
      printerId,
      forceClosing,
      forPreviousMonth = false,
      sweepKey = SnmpService.GLOBAL_SWEEP_KEY,
    } = payload;
    
    await this.scanLimit(async () => {
      let success = false;
      try {
        const printer = await this.printerRepository.findOne({
          where: { assetId: printerId },
          relations: ['asset'],
        });
        if (!printer) return;
        if ((printer.asset?.estado || '').trim().toUpperCase() === 'BAJA') {
          this.logger.warn(
            `Evento SNMP omitido para asset ${printerId} con estado BAJA.`,
          );
          return;
        }
        if (!this.isUnitAllowed(printer.unitId)) {
          this.logger.warn(
            `Evento SNMP omitido para asset ${printerId} (unit_id=${printer.unitId}) fuera de SNMP_UNIT_IDS.`,
          );
          return;
        }

        try {
          success = this.snmpMode === 'simulation'
              ? await this.simulateRead(printer)
              : await this.productionRead(printer);

          if (success && forceClosing) {
            // Auto (forPreviousMonth): no pisa un cierre ya existente.
            // Manual: forceUpdate=true para permitir adelantar/rehacer.
            await this.processMonthlyClosing(printer, new Date(), !forPreviousMonth, {
              forPreviousMonth,
            });
          }
        } catch (error) {
          this.logger.error(`Error procesando evento SNMP para ${printer.ipPrinter || printerId}:`, error);
        }
      } finally {
        this.trackScanResult(success, sweepKey);
      }
    });
  }

  private async simulateRead(printer: Printer): Promise<boolean> {
    const randomToner = Math.floor(Math.random() * 101);
    const randomStatus = Math.random() > 0.1 ? 'online' : 'offline';
    
    const currentPages = parseInt(printer.totalPagesPrinted || '0', 10);
    const addedPages = Math.floor(Math.random() * 50);
    const newPages = currentPages + addedPages;

    printer.printerStatus = randomStatus;
    printer.tonerLvl = randomToner;
    printer.totalPagesPrinted = newPages.toString();
    printer.lastReadAt = new Date();
    printer.updatedAt = new Date();

    await this.printerRepository.save(printer);
    await this.telemetryProcessor.processTonerTelemetry(printer.assetId, randomToner);
    this.eventEmitter.emit('snmp.printer.updated', {
      assetId: printer.assetId,
      totalPagesPrinted: newPages,
      deviceSerial: printer.asset?.serie ?? null,
    });
    
    this.logger.debug(`Simulated read for printer ${printer.assetId} successful (Level: ${randomToner}%).`);
    return randomStatus === 'online';
  }

  @Cron('0 3 * * *', { timeZone: MEXICO_CITY_TZ })
  async cleanupOldData() {
    this.logger.log('Iniciando limpieza de mantenimiento (3:00 AM)...');
    try {
      await this.telemetryProcessor.cleanupOldData();
    } catch (error) {
      this.logger.error('Error durante mantenimiento:', error);
    }
  }

  private async productionRead(printer: Printer): Promise<boolean> {
    const ip = printer.ipPrinter.trim().replace(/\s+/g, '');
    const maxRetries = 3;
    let retries = 0;

    while (retries < maxRetries) {
      try {
        let sysDescr = 'generic';
        try {
          const sysResult = await this.readSnmpOids(ip, [SYS_DESCR_OID]);
          if (sysResult[0]) sysDescr = sysResult[0].toString().toLowerCase();
        } catch (e) {
          this.logger.debug(`Fallo al leer sysDescr en ${ip}, usando driver generic.`);
        }

        const driver = SnmpDriverFactory.getDriver(sysDescr);
        const config = SNMP_DRIVERS_CONFIG[driver.getBrand().toLowerCase()] || SNMP_DRIVERS_CONFIG.generic;
        const session = this.createSnmpSession(ip);

        try {
          const tonerLvl = await driver.getTonerLevel(session, config);
          const totalPages = await driver.getTotalPages(session, config);
          const printOnly = await driver.getPrintOnlyPages(session, config);
          const copyOnly = await driver.getCopyOnlyPages(session, config);
          const kitLvl = await driver.getMaintenanceKitLevel(session, config);
          const imgLvl = await driver.getImageUnitLevel(session, config);

          const previousTotal = parseInt(printer.totalPagesPrinted || '0', 10);
          const delta = totalPages > previousTotal ? totalPages - previousTotal : 0;

          printer.printerStatus = 'online';
          printer.totalPagesPrinted = totalPages.toString();

          // Kyocera expone impresión/copia por KMCOMMON-MIB. Si no hay OIDs
          // (Lexmark/generic), conservamos el invariante histórico.
          if (printOnly !== null && copyOnly !== null) {
            printer.printOnlyPages = printOnly.toString();
            printer.copyPages = copyOnly.toString();
          } else if (printOnly !== null) {
            printer.printOnlyPages = printOnly.toString();
            printer.copyPages = Math.max(totalPages - printOnly, 0).toString();
          } else if (copyOnly !== null) {
            printer.copyPages = copyOnly.toString();
            printer.printOnlyPages = Math.max(totalPages - copyOnly, 0).toString();
          } else {
            const currentCopy = Math.min(
              parseInt(printer.copyPages || '0', 10),
              totalPages,
            );
            printer.copyPages = currentCopy.toString();
            printer.printOnlyPages = Math.max(totalPages - currentCopy, 0).toString();
          }

          // Solo persistimos niveles válidos (0-100); null = el dispositivo no lo reporta.
          if (tonerLvl !== null && tonerLvl !== undefined) {
            printer.tonerLvl = tonerLvl;
          }
          if (kitLvl !== null && kitLvl !== undefined) {
            printer.kitMttnceLvl = kitLvl;
          }
          if (imgLvl !== null && imgLvl !== undefined) {
            printer.uniImgLvl = imgLvl;
          }

          await this.syncAssetFromSnmp(printer.assetId, driver, session, printer.unitId);

          await this.telemetryProcessor.processTonerTelemetry(printer.assetId, tonerLvl, ip);

          printer.lastReadAt = new Date();
          printer.updatedAt = new Date();
          await this.printerRepository.save(printer);
          this.eventEmitter.emit('snmp.printer.updated', {
            assetId: printer.assetId,
            totalPagesPrinted: totalPages,
            deviceSerial: printer.asset?.serie ?? null,
          });

          this.logger.log(
            `Lectura SNMP exitosa para ${printer.assetId} (${ip}) [${driver.getBrand()}]: ` +
              `tóner=${tonerLvl ?? 'N/D'}%, páginas=${totalPages}, ` +
              `impresión=${printOnly ?? 'N/D'}, copia=${copyOnly ?? 'N/D'}, ` +
              `kit=${kitLvl ?? 'N/D'}%, imagen=${imgLvl ?? 'N/D'}% (delta=${delta})`,
          );

          return true;
        } finally {
          session.close();
        }
      } catch (error) {
        // Los errores de programación (bugs) no deben tratarse como fallo de red reintentable:
        // se relanzan de inmediato para que sean visibles y no marquen la impresora offline.
        if (
          error instanceof TypeError ||
          error instanceof ReferenceError ||
          error instanceof SyntaxError
        ) {
          this.logger.error(
            `Error de programación en lectura SNMP de ${printer.assetId} (${ip})`,
            error.stack,
          );
          throw error;
        }

        retries++;
        this.logger.debug(
          `Fallo SNMP en ${ip} (intento ${retries}/${maxRetries}): ${error?.message || error}`,
        );
        if (retries >= maxRetries) {
          this.logger.warn(
            `Impresora ${printer.assetId} (${ip}) marcada como offline tras ${maxRetries} intentos.`,
          );
          printer.printerStatus = 'offline';
          printer.updatedAt = new Date();
          await this.printerRepository.save(printer);
          return false;
        }
        await new Promise((res) => setTimeout(res, 2000));
      }
    }
    return false;
  }

  /**
   * Sincroniza marca/modelo/serie del activo SAI con lo que reporta el dispositivo.
   * Protegido por SNMP_UNIT_IDS y SNMP_ALLOW_ASSET_OVERWRITE (false por defecto):
   * si está desactivado, registra la discrepancia como alerta sin sobrescribir sai.assets.
   */
  private async syncAssetFromSnmp(
    assetId: string,
    driver: { getBrand(): string; getModelName(session: any, oids?: any): Promise<string>; getSerialNumber(session: any, oids?: any): Promise<string> },
    session: any,
    printerUnitId?: string | null,
  ): Promise<void> {
    try {
      if (!this.isUnitAllowed(printerUnitId)) {
        this.logger.warn(
          `Sincronización de activo omitida para asset ${assetId} (unit_id=${printerUnitId}) fuera de SNMP_UNIT_IDS.`,
        );
        return;
      }

      const model = (await driver.getModelName(session)).trim();
      const serial = (await driver.getSerialNumber(session)).trim();
      if (!model || model === 'Desconocido') return;
      if (!serial || serial === 'N/A') return;

      const asset = await this.assetRepository.findOne({ where: { id: assetId } });
      if (!asset) return;

      const marca = driver.getBrand();
      const changed =
        asset.marca !== marca ||
        asset.modelo !== model ||
        asset.serie !== serial;

      if (!changed) return;

      if (!this.snmpAllowAssetOverwrite) {
        this.logger.warn(
          `Discrepancia SNMP en asset ${assetId} (sobrescritura desactivada, SNMP_ALLOW_ASSET_OVERWRITE=false): ` +
            `SAI=${asset.marca} ${asset.modelo} (${asset.serie}) vs SNMP=${marca} ${model} (${serial})`,
        );
        await this.telemetryProcessor.registerAssetMismatchAlert?.(assetId, {
          expected: {
            marca: asset.marca,
            modelo: asset.modelo,
            serie: asset.serie,
          },
          reported: {
            marca,
            modelo: model,
            serie: serial,
          },
        });
        return;
      }

      asset.marca = marca;
      asset.modelo = model;
      asset.serie = serial;
      await this.assetRepository.save(asset);
      this.logger.log(
        `Inventario actualizado para asset ${assetId}: ${marca} ${model} (${serial})`,
      );
    } catch (error) {
      this.logger.debug(
        `No se pudo sincronizar inventario del asset ${assetId}: ${error?.message || error}`,
      );
    }
  }

  private readSnmpOids(ip: string, oids: string[]): Promise<any[]> {
    return new Promise((resolve, reject) => {
      const session = this.createSnmpSession(ip);
      session.get(oids, (error, varbinds) => {
        session.close();
        if (error || !varbinds) reject(error || new Error('No varbinds'));
        else resolve(varbinds.map((vb) => (snmp.isVarbindError(vb) ? null : vb.value)));
      });
    });
  }

  private async processMonthlyClosing(
    printer: Printer,
    date: Date = new Date(),
    forceUpdate: boolean = false,
    options?: { forPreviousMonth?: boolean },
  ) {
    const mxTime = getMexicoCityDate(date);

    let targetYear = mxTime.getFullYear();
    let targetMonth = mxTime.getMonth() + 1; // 1-12

    if (options?.forPreviousMonth) {
      // Cierre automático del primer día hábil: siempre el mes calendario anterior.
      const prev = this.previousCalendarMonth(mxTime);
      targetYear = prev.year;
      targetMonth = prev.month;
    } else if (mxTime.getDate() <= 5) {
      // Manual en ventana temprana: el cierre es para el mes pasado.
      targetMonth -= 1;
      if (targetMonth === 0) {
        targetMonth = 12;
        targetYear -= 1;
      }
    }

    const currentYear = targetYear;
    const currentMonth = targetMonth;

    try {
      // Revisa si ya procesamos este mes (idempotencia)
      const existingStat = await this.printerMonthlyStatRepository.findOne({
        where: {
          assetId: printer.assetId,
          year: currentYear,
          month: currentMonth,
        },
      });

      if (existingStat && !forceUpdate) {
        return;
      }

      const currentTotal = parseInt(printer.totalPagesPrinted || '0', 10);
      const currentPrint = parseInt(printer.printOnlyPages || '0', 10);
      const currentCopy = parseInt(printer.copyPages || '0', 10);

      if (isNaN(currentTotal) || currentTotal <= 0) {
        return;
      }

      // Busca el ÚLTIMO registro cronológico para esta impresora (excluyendo el mes actual)
      const lastStat = await this.printerMonthlyStatRepository
        .createQueryBuilder('stat')
        .where('stat.assetId = :assetId', { assetId: printer.assetId })
        .andWhere(
          '(stat.year < :year OR (stat.year = :year AND stat.month < :month))',
          { year: currentYear, month: currentMonth },
        )
        .orderBy('stat.year', 'DESC')
        .addOrderBy('stat.month', 'DESC')
        .getOne();

      let lastTotal = 0;
      let lastPrint = 0;
      let lastCopy = 0;

      if (lastStat) {
        lastTotal = parseInt(lastStat.printTotalReading || '0', 10);
        lastPrint = parseInt(lastStat.printOnlyReading || '0', 10);
        lastCopy = parseInt(lastStat.copyReading || '0', 10);

        if (lastTotal === 0 && currentTotal > 0) {
          lastTotal = currentTotal;
          lastPrint = currentPrint;
          lastCopy = currentCopy;
        }
      } else {
        lastTotal = currentTotal;
        lastPrint = currentPrint;
        lastCopy = currentCopy;
      }

      let printTotalDelta: number;
      let printOnlyDelta: number;
      let copyDelta: number;

      if (lastTotal > 0 && currentTotal < lastTotal) {
        // Reemplazo de hardware o reinicio de contador en el mismo asset_id:
        // conservamos el consumo acumulado del equipo nuevo en lugar de truncar a 0.
        printTotalDelta = currentTotal;
        if (currentPrint > 0 || currentCopy > 0) {
          printOnlyDelta = Math.max(currentPrint, 0);
          copyDelta = Math.max(currentCopy, 0);
        } else {
          printOnlyDelta = currentTotal;
          copyDelta = 0;
        }
        this.logger.warn(
          `Reinicio de contador / reemplazo detectado para asset ${printer.assetId}: ` +
            `lectura previa=${lastTotal}, actual=${currentTotal}. Registrando delta post-reemplazo=${printTotalDelta}.`,
        );
      } else {
        printTotalDelta = currentTotal - lastTotal;
        printOnlyDelta = currentPrint - lastPrint;
        copyDelta = currentCopy - lastCopy;

        if (lastTotal > 0 && lastPrint === 0 && lastCopy === 0) {
          if (currentTotal > 0) {
            const ratioP = currentPrint / currentTotal;
            printOnlyDelta = Math.floor(printTotalDelta * ratioP);
            copyDelta = printTotalDelta - printOnlyDelta;
          } else {
            printOnlyDelta = printTotalDelta;
            copyDelta = 0;
          }
        }

        if (printTotalDelta < 0) printTotalDelta = 0;
        if (printOnlyDelta < 0) printOnlyDelta = 0;
        if (copyDelta < 0) copyDelta = 0;
      }

      const stat = existingStat || this.printerMonthlyStatRepository.create({
        assetId: printer.assetId,
        year: currentYear,
        month: currentMonth,
      });

      stat.printTotalDelta = printTotalDelta.toString();
      stat.printOnlyDelta = printOnlyDelta.toString();
      stat.copyDelta = copyDelta.toString();
      stat.printTotalReading = currentTotal.toString();
      stat.printOnlyReading = currentPrint.toString();
      stat.copyReading = currentCopy.toString();
      stat.updatedAt = new Date();

      await this.printerMonthlyStatRepository.save(stat);
      this.logger.log(
        `Cierre ${currentYear}-${String(currentMonth).padStart(2, '0')} guardado para ${printer.assetId}. ` +
          `Total Δ=${printTotalDelta}, impresión Δ=${printOnlyDelta}, copia Δ=${copyDelta}` +
          (options?.forPreviousMonth ? ' (automático)' : forceUpdate ? ' (manual)' : ''),
      );
    } catch (err) {
      this.logger.error(
        `Error processing monthly closing for printer ${printer.assetId}`,
        err.stack,
      );
    }
  }
}
