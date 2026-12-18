import {
  Injectable,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SupabaseService } from '../../integrations/supabase/supabase.service';

// Basic Queries / DTOs
import { PrintersRepository } from './repositories/printers.repository';
import { PrinterSummaryDto } from './dto/printer-summary.dto';

// Entities
import { PrinterMonthlyStat } from './entities/printer-monthly-stat.entity';
import { Printer } from './entities/printer.entity';
import { PrinterTonerChange } from '../toners/entities/printer-toner-change.entity';
import { PrinterStatusLog } from './entities/printer-status-log.entity';
import { Alert } from './entities/alert.entity';

import { PrintersAccessService } from './printers-access.service';
import { UnitTechnician } from './entities/unit-technician.entity';
import { normalizeUnitIds, type UnitScope } from '../../common/utils/unit-scope';

/**
 * @class PrintersService
 * @description Servicio core para operaciones básicas de impresoras. 
 * Delega la seguridad a PrintersAccessService y la analítica a PrintersStatsService.
 */
@Injectable()
export class PrintersService {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly accessService: PrintersAccessService,
    private readonly printersRepository: PrintersRepository,
    @InjectRepository(Printer)
    private readonly printerRepository: Repository<Printer>,
    @InjectRepository(PrinterMonthlyStat)
    private readonly printerMonthlyStatRepository: Repository<PrinterMonthlyStat>,
    @InjectRepository(PrinterStatusLog)
    private readonly printerStatusLogRepository: Repository<PrinterStatusLog>,
    @InjectRepository(PrinterTonerChange)
    private readonly tonerChangeRepository: Repository<PrinterTonerChange>,
    @InjectRepository(Alert)
    private readonly alertRepository: Repository<Alert>,
    @InjectRepository(UnitTechnician)
    private readonly unitTechnicianRepository: Repository<UnitTechnician>,
  ) {}

  // ==========================================
  //  BASIC PRINTER METHODS
  // ==========================================

  async getPrintersByUserArea(areaId: string) {
    const rows = await this.printersRepository.getPrintersByAreaQuery(areaId);
    if (!rows) return [];
    return rows.map((row) => new PrinterSummaryDto(row));
  }

  async getPrintersByUnit(userUnitScope: UnitScope) {
    const unitIds = normalizeUnitIds(userUnitScope);
    if (unitIds.length === 0) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    const rows = await this.printersRepository.getPrintersByUnitQuery(unitIds);
    if (!rows) return [];
    return rows.map((row) => new PrinterSummaryDto(row));
  }

  /**
   * Correo del técnico activo de la unidad. Destinatario por defecto
   * de las notificaciones / solicitudes de consumibles.
   */
  async getUnitTechnicianEmail(userUnitScope: UnitScope): Promise<{ email: string | null; name: string | null }> {
    const unitIds = normalizeUnitIds(userUnitScope);
    if (unitIds.length === 0) throw new ForbiddenException('El usuario no tiene una unidad asignada');

    const qb = this.unitTechnicianRepository
      .createQueryBuilder('ut')
      .innerJoinAndSelect('ut.employee', 'employee');

    if (unitIds.length === 1) {
      qb.where('ut.unit_id = :unitId', { unitId: unitIds[0] });
    } else {
      qb.where('ut.unit_id IN (:...unitIds)', { unitIds });
    }

    const technician = await qb
      .andWhere('ut.is_active = true')
      .orderBy('ut.updated_at', 'DESC')
      .getOne();

    const email = technician?.employee?.email?.trim()?.toLowerCase() || null;
    const name = technician?.employee
      ? `${technician.employee.nombre || ''} ${technician.employee.apellido_pat || ''} ${technician.employee.apellido_mat || ''}`.trim() || null
      : null;

    return { email, name };
  }

  async getPrinterById(printerId: string, userUnitScope: UnitScope) {
    const printer = await this.accessService.validatePrinterAccess(printerId, userUnitScope);
    return new PrinterSummaryDto(printer);
  }

  async registerManualTonerChange(printerId: string, userUnitScope: UnitScope) {
    await this.accessService.validatePrinterAccess(printerId, userUnitScope);
    const change = this.tonerChangeRepository.create({
      assetId: printerId,
      changedAt: new Date(),
      detectionType: 'manual',
    });
    await this.tonerChangeRepository.save(change);
    return { success: true, message: 'Cambio de tóner registrado' };
  }

  async getOperationalStatus(userUnitScope: UnitScope) {
    const unitIds = normalizeUnitIds(userUnitScope);
    if (unitIds.length === 0) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const totalQb = this.printerRepository
      .createQueryBuilder('p')
      .innerJoin('p.asset', 'asset');
    if (unitIds.length === 1) {
      totalQb.where('p.unit_id = :unitId', { unitId: unitIds[0] });
    } else {
      totalQb.where('p.unit_id IN (:...unitIds)', { unitIds });
    }
    const totalCount = await totalQb
      .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
      .getCount();

    const onlineQb = this.printerRepository
      .createQueryBuilder('p')
      .innerJoin('p.asset', 'asset');
    if (unitIds.length === 1) {
      onlineQb.where('p.unit_id = :unitId', { unitId: unitIds[0] });
    } else {
      onlineQb.where('p.unit_id IN (:...unitIds)', { unitIds });
    }
    const onlineCount = await onlineQb
      .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
      .andWhere('p.printer_status = :status', { status: 'online' })
      .andWhere('p.last_read_at >= :ago', { ago: startOfToday })
      .getCount();

    return { total: totalCount, online: onlineCount, offline: totalCount - onlineCount };
  }

  // ==========================================
  //  ALERTS (OPERATIONAL)
  // ==========================================

  async getActiveAlerts(printerId: string, userUnitScope: UnitScope) {
    await this.accessService.validatePrinterAccess(printerId, userUnitScope);
    return await this.alertRepository.find({
      where: { printerId, status: 'PENDING' },
      order: { createdAt: 'DESC' },
    });
  }

  async resolveAlert(alertId: string, userUnitScope: UnitScope) {
    const alert = await this.alertRepository.findOne({ where: { id: alertId }, relations: ['printer'] });
    if (!alert) throw new BadRequestException('Alerta no encontrada');
    await this.accessService.validatePrinterAccess(alert.printerId, userUnitScope);

    alert.status = 'RESOLVED';
    alert.resolvedAt = new Date();
    await this.alertRepository.save(alert);
    return { success: true, message: 'Alerta marcada como atendida' };
  }
}
