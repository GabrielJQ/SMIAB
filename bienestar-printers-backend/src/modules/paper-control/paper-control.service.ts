import {
  Injectable,
  Logger,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { PrintControlAccessory } from './entities/print-control-accessory.entity';
import { PrintControlPaperBatch } from './entities/print-control-paper-batch.entity';
import { PrintControlPaperDelivery } from './entities/print-control-paper-delivery.entity';
import { Printer } from '../printers/entities/printer.entity';
import { PrintersAccessService } from '../printers/printers-access.service';
import { normalizeUnitIds, type UnitScope } from '../../common/utils/unit-scope';
import {
  reconcileBoxDelivery,
  type ReconciliationResult,
} from './domain/reconciliation.engine';
import type {
  CreatePaperBatchDto,
  CreatePaperDeliveryDto,
} from './dto/paper-control.dto';

export interface PrinterPaperOverviewItem {
  assetId: string;
  unitId: string;
  unitName: string | null;
  departmentName: string | null;
  ipAddress: string;
  printerName: string;
  marca: string | null;
  modelo: string | null;
  serie: string | null;
  totalPagesPrinted: number;
  accessory: {
    accessoryType: string;
    serialNumber: string;
    partida: number | null;
  } | null;
  responsible: {
    employeeId: string;
    name: string;
    expediente: string | null;
    email: string | null;
  } | null;
  openDelivery: {
    id: string;
    boxesDelivered: number;
    sheetsDelivered: number;
    counterAtDelivery: number;
    wasteSheetsReported: number;
    deliveredAt: Date;
    reconciliation: ReconciliationResult;
  } | null;
}

@Injectable()
export class PaperControlService {
  private readonly logger = new Logger(PaperControlService.name);

  constructor(
    @InjectRepository(PrintControlAccessory)
    private readonly accessoryRepo: Repository<PrintControlAccessory>,
    @InjectRepository(PrintControlPaperBatch)
    private readonly batchRepo: Repository<PrintControlPaperBatch>,
    @InjectRepository(PrintControlPaperDelivery)
    private readonly deliveryRepo: Repository<PrintControlPaperDelivery>,
    @InjectRepository(Printer)
    private readonly printerRepo: Repository<Printer>,
    private readonly accessService: PrintersAccessService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async getOverview(unitScope: UnitScope) {
    const unitIds = normalizeUnitIds(unitScope);
    if (unitIds.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }

    const qb = this.printerRepo
      .createQueryBuilder('printer')
      .innerJoinAndSelect('printer.asset', 'asset')
      .leftJoinAndSelect('asset.assignments', 'assignment', 'assignment.is_current = true')
      .leftJoinAndSelect('assignment.employee', 'employee')
      .leftJoinAndSelect('printer.department', 'department')
      .leftJoinAndSelect('printer.unit', 'unit')
      .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'");

    if (unitIds.length === 1) {
      qb.andWhere('printer.unitId = :unitId', { unitId: unitIds[0] });
    } else {
      qb.andWhere('printer.unitId IN (:...unitIds)', { unitIds });
    }

    const [printers, accessories, openDeliveries, batches] = await Promise.all([
      qb.orderBy('printer.namePrinter', 'ASC').getMany(),
      this.accessoryRepo.find({ where: { unitId: In(unitIds) } }),
      this.deliveryRepo.find({
        where: { unitId: In(unitIds), status: 'OPEN' },
        order: { deliveredAt: 'DESC' },
      }),
      this.batchRepo.find({
        where: { unitId: In(unitIds) },
        order: { receivedAt: 'DESC' },
      }),
    ]);

    const accessoryByAsset = new Map(accessories.map((a) => [String(a.assetId), a]));
    const openDeliveryByAsset = new Map<string, PrintControlPaperDelivery>();
    for (const d of openDeliveries) {
      if (!openDeliveryByAsset.has(String(d.assetId))) {
        openDeliveryByAsset.set(String(d.assetId), d);
      }
    }

    const counts = {
      OK: 0,
      REORDER_SOON: 0,
      EARLY_REQUEST_MISMATCH: 0,
      UNTRACKED_SURPLUS: 0,
      NO_OPEN_BOX: 0,
    };

    const items: PrinterPaperOverviewItem[] = printers.map((printer) => {
      const assetId = String(printer.assetId);
      const accessory = accessoryByAsset.get(assetId) || null;
      const openDelivery = openDeliveryByAsset.get(assetId) || null;
      const currentCounter = Number(printer.totalPagesPrinted || 0);
      const currentAssignment = printer.asset?.assignments?.find(
        (a) => a.isCurrent !== false,
      );
      const emp = currentAssignment?.employee;

      let deliveryView: PrinterPaperOverviewItem['openDelivery'] = null;
      if (openDelivery) {
        const reconciliation = reconcileBoxDelivery({
          sheetsDelivered: openDelivery.sheetsDelivered,
          counterAtDelivery: Number(openDelivery.counterAtDelivery || 0),
          currentCounter,
          wasteSheetsReported: openDelivery.wasteSheetsReported || 0,
          deviceSerialAtDelivery: openDelivery.deviceSerialAtDelivery,
          currentDeviceSerial: printer.asset?.serie,
        });
        counts[reconciliation.status] += 1;
        deliveryView = {
          id: String(openDelivery.id),
          boxesDelivered: openDelivery.boxesDelivered,
          sheetsDelivered: openDelivery.sheetsDelivered,
          counterAtDelivery: Number(openDelivery.counterAtDelivery || 0),
          wasteSheetsReported: openDelivery.wasteSheetsReported || 0,
          deliveredAt: openDelivery.deliveredAt,
          reconciliation,
        };
      } else {
        counts.NO_OPEN_BOX += 1;
      }

      return {
        assetId,
        unitId: String(printer.unitId),
        unitName: printer.unit?.uninom || null,
        departmentName: printer.department?.areanom || null,
        ipAddress: printer.ipPrinter,
        printerName: printer.namePrinter || printer.ipPrinter,
        marca: printer.asset?.marca || null,
        modelo: printer.asset?.modelo || null,
        serie: printer.asset?.serie || null,
        totalPagesPrinted: currentCounter,
        accessory: accessory
          ? {
              accessoryType: accessory.accessoryType,
              serialNumber: accessory.serialNumber,
              partida: accessory.partida,
            }
          : null,
        responsible: emp
          ? {
              employeeId: String(emp.id),
              name: `${emp.nombre || ''} ${emp.apellido_pat || ''} ${emp.apellido_mat || ''}`.trim(),
              expediente: emp.expediente ?? null,
              email: emp.email || null,
            }
          : null,
        openDelivery: deliveryView,
      };
    });

    const stockSummary = {
      totalBatches: batches.length,
      boxesReceivedTotal: batches.reduce((acc, b) => acc + (b.boxesReceived || 0), 0),
      boxesRemainingTotal: batches.reduce((acc, b) => acc + (b.boxesRemaining || 0), 0),
    };

    return {
      summary: {
        totalActivePrinters: items.length,
        counts,
        stock: stockSummary,
      },
      items,
    };
  }

  async listBatches(unitScope: UnitScope) {
    const unitIds = normalizeUnitIds(unitScope);
    if (unitIds.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }
    return this.batchRepo.find({
      where: { unitId: In(unitIds) },
      order: { receivedAt: 'DESC' },
    });
  }

  async createBatch(
    unitScope: UnitScope,
    dto: CreatePaperBatchDto,
    userEmail?: string,
  ) {
    const unitIds = normalizeUnitIds(unitScope);
    if (unitIds.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }

    const targetUnitId = dto.unitId?.trim() || unitIds[0];
    if (!unitIds.includes(targetUnitId)) {
      throw new ForbiddenException('No tienes acceso a la unidad solicitada');
    }

    const batch = this.batchRepo.create({
      unitId: targetUnitId,
      supplierName: dto.supplierName?.trim() || 'INDUSTRIAS SANDOVAL',
      receivedAt: new Date(),
      boxesReceived: dto.boxesReceived,
      sheetsPerBox: dto.sheetsPerBox ?? 5000,
      boxesRemaining: dto.boxesReceived,
      receiptReference: dto.receiptReference?.trim() || null,
      notes: dto.notes?.trim() || null,
      createdByEmail: userEmail?.trim().toLowerCase() || null,
    });

    return this.batchRepo.save(batch);
  }

  async listDeliveries(unitScope: UnitScope, status?: 'OPEN' | 'CLOSED') {
    const unitIds = normalizeUnitIds(unitScope);
    if (unitIds.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }
    const where: any = { unitId: In(unitIds) };
    if (status) where.status = status;
    return this.deliveryRepo.find({
      where,
      order: { deliveredAt: 'DESC' },
      take: 200,
    });
  }

  async createDelivery(
    unitScope: UnitScope,
    dto: CreatePaperDeliveryDto,
    userEmail?: string,
  ) {
    const unitIds = normalizeUnitIds(unitScope);
    await this.accessService.validatePrinterAccess(dto.assetId, unitIds);

    const printer = await this.printerRepo
      .createQueryBuilder('printer')
      .innerJoinAndSelect('printer.asset', 'asset')
      .leftJoinAndSelect('asset.assignments', 'assignment', 'assignment.is_current = true')
      .where('printer.assetId = :assetId', { assetId: dto.assetId })
      .getOne();

    if (!printer || !printer.asset) {
      throw new NotFoundException(`Impresora ${dto.assetId} no encontrada`);
    }
    if ((printer.asset.estado || '').trim().toUpperCase() === 'BAJA') {
      throw new BadRequestException(
        'No se puede entregar papel a un equipo dado de BAJA',
      );
    }

    const currentCounter = Number(printer.totalPagesPrinted || 0);
    const currentSerial = printer.asset.serie || null;
    const boxesDelivered = dto.boxesDelivered ?? 1;
    let sheetsPerBox = dto.sheetsPerBox ?? 5000;

    if (dto.batchId) {
      const batch = await this.batchRepo.findOne({ where: { id: dto.batchId } });
      if (!batch) {
        throw new NotFoundException(`Remesa ${dto.batchId} no encontrada`);
      }
      if (!unitIds.includes(String(batch.unitId))) {
        throw new ForbiddenException('La remesa seleccionada pertenece a otra unidad');
      }
      if (batch.boxesRemaining < boxesDelivered) {
        throw new BadRequestException(
          `Saldo insuficiente en la remesa (disponibles: ${batch.boxesRemaining}, solicitadas: ${boxesDelivered})`,
        );
      }
      batch.boxesRemaining -= boxesDelivered;
      sheetsPerBox = dto.sheetsPerBox ?? batch.sheetsPerBox ?? 5000;
      await this.batchRepo.save(batch);
    }

    // Si existe una caja abierta en el equipo, evaluarla como solicitud de reposición antes de cerrarla.
    let previousClosed: PrintControlPaperDelivery | null = null;
    const openDelivery = await this.deliveryRepo.findOne({
      where: { assetId: String(printer.assetId), status: 'OPEN' },
      order: { deliveredAt: 'DESC' },
    });

    if (openDelivery) {
      const totalWaste =
        (openDelivery.wasteSheetsReported || 0) + (dto.wasteOnPreviousBox || 0);
      const evaluation = reconcileBoxDelivery({
        sheetsDelivered: openDelivery.sheetsDelivered,
        counterAtDelivery: Number(openDelivery.counterAtDelivery || 0),
        currentCounter,
        wasteSheetsReported: totalWaste,
        deviceSerialAtDelivery: openDelivery.deviceSerialAtDelivery,
        currentDeviceSerial: currentSerial,
        isEarlyReplacementRequest: true,
      });

      openDelivery.wasteSheetsReported = totalWaste;
      openDelivery.lastCounterObserved = String(currentCounter);
      openDelivery.reconciliationStatus = evaluation.status;
      openDelivery.status = 'CLOSED';
      openDelivery.closedAt = new Date();
      previousClosed = await this.deliveryRepo.save(openDelivery);

      if (
        evaluation.status === 'EARLY_REQUEST_MISMATCH' ||
        evaluation.status === 'UNTRACKED_SURPLUS'
      ) {
        this.eventEmitter.emit('paper.reconciliation.mismatch', {
          deliveryId: String(previousClosed.id),
          assetId: String(printer.assetId),
          unitId: String(printer.unitId),
          status: evaluation.status,
          reconciliation: evaluation,
        });
      }
    }

    const currentAssignment = printer.asset.assignments?.find(
      (a) => a.isCurrent !== false,
    );

    const newDelivery = this.deliveryRepo.create({
      assetId: String(printer.assetId),
      unitId: String(printer.unitId),
      batchId: dto.batchId || null,
      employeeId: currentAssignment?.employeeId ? String(currentAssignment.employeeId) : null,
      boxesDelivered,
      sheetsPerBox,
      sheetsDelivered: boxesDelivered * sheetsPerBox,
      counterAtDelivery: String(currentCounter),
      deviceSerialAtDelivery: currentSerial,
      lastCounterObserved: String(currentCounter),
      wasteSheetsReported: 0,
      reconciliationStatus: 'OK',
      status: 'OPEN',
      deliveredAt: new Date(),
      notes: dto.notes?.trim() || null,
      createdByEmail: userEmail?.trim().toLowerCase() || null,
    });

    const saved = await this.deliveryRepo.save(newDelivery);

    return {
      delivery: saved,
      previousClosed,
    };
  }

  async updateDeliveryWaste(
    deliveryId: string,
    unitScope: UnitScope,
    wasteSheetsReported: number,
  ) {
    const unitIds = normalizeUnitIds(unitScope);
    const delivery = await this.deliveryRepo.findOne({ where: { id: deliveryId } });
    if (!delivery) {
      throw new NotFoundException(`Entrega ${deliveryId} no encontrada`);
    }
    if (!unitIds.includes(String(delivery.unitId))) {
      throw new ForbiddenException('No tienes acceso a esta entrega (otra unidad)');
    }

    delivery.wasteSheetsReported = Math.max(0, wasteSheetsReported);
    const evaluation = reconcileBoxDelivery({
      sheetsDelivered: delivery.sheetsDelivered,
      counterAtDelivery: Number(delivery.counterAtDelivery || 0),
      currentCounter: Number(delivery.lastCounterObserved || delivery.counterAtDelivery || 0),
      wasteSheetsReported: delivery.wasteSheetsReported,
    });
    delivery.reconciliationStatus = evaluation.status;

    const saved = await this.deliveryRepo.save(delivery);
    return { delivery: saved, reconciliation: evaluation };
  }

  @OnEvent('snmp.printer.updated', { async: true })
  async handleSnmpPrinterUpdated(payload: {
    assetId: string;
    totalPagesPrinted: number;
    deviceSerial?: string | null;
  }) {
    try {
      await this.reconcilePrinterOpenDelivery(
        payload.assetId,
        payload.totalPagesPrinted,
        payload.deviceSerial,
      );
    } catch (error) {
      this.logger.warn(
        `No se pudo conciliar caja abierta para asset ${payload.assetId}: ${error?.message || error}`,
      );
    }
  }

  async reconcilePrinterOpenDelivery(
    assetId: string,
    currentCounter: number,
    currentSerial?: string | null,
  ) {
    const openDelivery = await this.deliveryRepo.findOne({
      where: { assetId: String(assetId), status: 'OPEN' },
      order: { deliveredAt: 'DESC' },
    });
    if (!openDelivery) return null;

    const evaluation = reconcileBoxDelivery({
      sheetsDelivered: openDelivery.sheetsDelivered,
      counterAtDelivery: Number(openDelivery.counterAtDelivery || 0),
      currentCounter,
      wasteSheetsReported: openDelivery.wasteSheetsReported || 0,
      deviceSerialAtDelivery: openDelivery.deviceSerialAtDelivery,
      currentDeviceSerial: currentSerial,
    });

    openDelivery.lastCounterObserved = String(currentCounter);
    openDelivery.reconciliationStatus = evaluation.status;
    await this.deliveryRepo.save(openDelivery);

    if (evaluation.status === 'UNTRACKED_SURPLUS') {
      this.eventEmitter.emit('paper.reconciliation.mismatch', {
        deliveryId: String(openDelivery.id),
        assetId: String(openDelivery.assetId),
        unitId: String(openDelivery.unitId),
        status: evaluation.status,
        reconciliation: evaluation,
      });
    }

    return evaluation;
  }

  async reconcileUnitOpenDeliveries(unitScope: UnitScope) {
    const unitIds = normalizeUnitIds(unitScope);
    const openDeliveries = await this.deliveryRepo.find({
      where: { unitId: In(unitIds), status: 'OPEN' },
    });
    if (openDeliveries.length === 0) {
      return { reconciled: 0, mismatches: 0 };
    }

    const assetIds = Array.from(new Set(openDeliveries.map((d) => String(d.assetId))));
    const printers = await this.printerRepo
      .createQueryBuilder('printer')
      .innerJoinAndSelect('printer.asset', 'asset')
      .where('printer.assetId IN (:...assetIds)', { assetIds })
      .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
      .getMany();

    const printerMap = new Map(printers.map((p) => [String(p.assetId), p]));
    let reconciled = 0;
    let mismatches = 0;

    for (const delivery of openDeliveries) {
      const printer = printerMap.get(String(delivery.assetId));
      if (!printer) continue;
      const res = await this.reconcilePrinterOpenDelivery(
        String(printer.assetId),
        Number(printer.totalPagesPrinted || 0),
        printer.asset?.serie,
      );
      if (res) {
        reconciled++;
        if (
          res.status === 'EARLY_REQUEST_MISMATCH' ||
          res.status === 'UNTRACKED_SURPLUS'
        ) {
          mismatches++;
        }
      }
    }

    return { reconciled, mismatches };
  }
}
