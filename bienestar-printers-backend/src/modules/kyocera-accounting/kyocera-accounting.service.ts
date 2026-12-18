import {
  Injectable,
  Logger,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { PrintControlJobLog } from './entities/print-control-job-log.entity';
import { PrintControlUserCounter } from './entities/print-control-user-counter.entity';
import { Printer } from '../printers/entities/printer.entity';
import { Employee } from '../printers/entities/employee.entity';
import { UnitTechnician } from '../printers/entities/unit-technician.entity';
import { PrintersAccessService } from '../printers/printers-access.service';
import { normalizeUnitIds, type UnitScope } from '../../common/utils/unit-scope';
import {
  buildSegmentedAccountPlan,
  sanitizeDocumentName,
  VISITOR_ACCOUNT_ID,
} from './domain/account-provisioning.engine';
import { KyoceraCcrxClient } from './ccrx/kyocera-ccrx.client';
import type {
  IngestJobLogItemDto,
  IngestUserCounterItemDto,
} from './dto/kyocera-accounting.dto';

@Injectable()
export class KyoceraAccountingService {
  private readonly logger = new Logger(KyoceraAccountingService.name);
  private readonly ccrxClient: KyoceraCcrxClient;

  constructor(
    @InjectRepository(PrintControlJobLog)
    private readonly jobLogRepo: Repository<PrintControlJobLog>,
    @InjectRepository(PrintControlUserCounter)
    private readonly userCounterRepo: Repository<PrintControlUserCounter>,
    @InjectRepository(Printer)
    private readonly printerRepo: Repository<Printer>,
    @InjectRepository(Employee)
    private readonly employeeRepo: Repository<Employee>,
    @InjectRepository(UnitTechnician)
    private readonly unitTechRepo: Repository<UnitTechnician>,
    private readonly accessService: PrintersAccessService,
    private readonly configService: ConfigService,
  ) {
    this.ccrxClient = new KyoceraCcrxClient({
      timeoutMs: parseInt(this.configService.get<string>('CCRX_TIMEOUT_MS') || '12000', 10),
      requestDelayMs: parseInt(this.configService.get<string>('CCRX_REQUEST_DELAY_MS') || '150', 10),
    });
  }

  private isCcrxDryRun(): boolean {
    return (this.configService.get<string>('CCRX_DRY_RUN') ?? 'true').trim().toLowerCase() !== 'false';
  }

  private async loadActivePrinter(assetId: string, unitScope: UnitScope): Promise<Printer> {
    const unitIds = normalizeUnitIds(unitScope);
    await this.accessService.validatePrinterAccess(assetId, unitIds);

    const printer = await this.printerRepo
      .createQueryBuilder('printer')
      .innerJoinAndSelect('printer.asset', 'asset')
      .leftJoinAndSelect('printer.department', 'department')
      .leftJoinAndSelect('printer.unit', 'unit')
      .where('printer.assetId = :assetId', { assetId: String(assetId) })
      .getOne();

    if (!printer || !printer.asset) {
      throw new NotFoundException(`Impresora ${assetId} no encontrada`);
    }
    if ((printer.asset.estado || '').trim().toUpperCase() === 'BAJA') {
      throw new BadRequestException('No se puede operar Job Accounting sobre un equipo en BAJA');
    }
    return printer;
  }

  async getDeviceProvisioningPlan(assetId: string, unitScope: UnitScope) {
    const printer = await this.loadActivePrinter(assetId, unitScope);

    const departmentEmployees = printer.departmentId
      ? await this.employeeRepo.find({
          where: { departmentId: String(printer.departmentId) },
        })
      : [];

    const unitTechs = await this.unitTechRepo
      .createQueryBuilder('ut')
      .innerJoinAndSelect('ut.employee', 'employee')
      .where('ut.unit_id = :unitId', { unitId: String(printer.unitId) })
      .andWhere('ut.is_active = true')
      .getMany();

    const existingCounters = await this.userCounterRepo.find({
      where: { assetId: String(printer.assetId), isActive: true },
    });

    const plan = buildSegmentedAccountPlan({
      departmentEmployees: departmentEmployees.map((e) => ({
        expediente: e.expediente,
        name: `${e.nombre || ''} ${e.apellido_pat || ''} ${e.apellido_mat || ''}`.trim(),
        status: e.status,
      })),
      unitSupportEmployees: unitTechs
        .map((t) => t.employee)
        .filter(Boolean)
        .map((e) => ({
          expediente: e.expediente,
          name: `${e.nombre || ''} ${e.apellido_pat || ''} ${e.apellido_mat || ''}`.trim(),
          status: e.status || 'Activo',
        })),
      existingDeviceAccounts: existingCounters.map((c) => ({
        expediente: c.expediente,
        totalPages: Number(c.totalPages || 0),
        isVisitor: c.isVisitor,
      })),
    });

    return {
      assetId: String(printer.assetId),
      unitId: String(printer.unitId),
      unitName: printer.unit?.uninom || null,
      departmentName: printer.department?.areanom || null,
      ipAddress: printer.ipPrinter,
      dryRunDefault: this.isCcrxDryRun(),
      plan,
    };
  }

  async syncDeviceAccounting(assetId: string, unitScope: UnitScope) {
    const planResult = await this.getDeviceProvisioningPlan(assetId, unitScope);
    const dryRun = this.isCcrxDryRun();

    // Persiste catálogo de cuentas planeadas y marca bajas en print_control_user_counters
    for (const acc of planResult.plan.accountsToProvision) {
      const existing = await this.userCounterRepo.findOne({
        where: { assetId: String(assetId), expediente: acc.expediente },
      });
      if (!existing) {
        const created = this.userCounterRepo.create({
          assetId: String(assetId),
          unitId: planResult.unitId,
          expediente: acc.expediente,
          accountName: acc.accountName,
          isVisitor: acc.isVisitor,
          quotaPages: acc.quotaPages,
          isActive: true,
          lastSyncedAt: new Date(),
        });
        await this.userCounterRepo.save(created);
      } else {
        existing.accountName = acc.accountName;
        existing.isVisitor = acc.isVisitor;
        existing.quotaPages = acc.quotaPages;
        existing.isActive = true;
        existing.lastSyncedAt = new Date();
        await this.userCounterRepo.save(existing);
      }
    }

    for (const deact of planResult.plan.accountsToDeactivate) {
      const existing = await this.userCounterRepo.findOne({
        where: { assetId: String(assetId), expediente: deact.expediente },
      });
      if (existing) {
        existing.isActive = false;
        existing.lastSyncedAt = new Date();
        await this.userCounterRepo.save(existing);
      }
    }

    if (dryRun) {
      return {
        dryRun: true,
        probed: false,
        message: 'Sincronización ejecutada en modo DRY_RUN (CCRX_DRY_RUN=true). Cuentas planeadas y bajas actualizadas en SAI satélite sin abrir sesión CCRX.',
        plan: planResult.plan,
      };
    }

    const printer = await this.loadActivePrinter(assetId, unitScope);
    const serial = printer.asset?.serie || '';
    if (!serial) {
      throw new BadRequestException('El equipo no cuenta con serie registrada para derivar sesión CCRX');
    }

    const probe = await this.ccrxClient.probeJobAccountingEndpoints(
      printer.ipPrinter,
      serial,
    );

    return {
      dryRun: false,
      probed: true,
      ccrxProbe: probe,
      plan: planResult.plan,
    };
  }

  async ingestJobLogs(
    assetId: string,
    unitScope: UnitScope,
    jobs: IngestJobLogItemDto[],
  ) {
    const printer = await this.loadActivePrinter(assetId, unitScope);
    let inserted = 0;
    let skipped = 0;

    for (const item of jobs) {
      const existing = await this.jobLogRepo.findOne({
        where: { assetId: String(printer.assetId), sourceJobId: item.sourceJobId },
      });
      if (existing) {
        skipped++;
        continue;
      }

      const row = this.jobLogRepo.create({
        assetId: String(printer.assetId),
        unitId: String(printer.unitId),
        expediente: item.expediente.trim().slice(0, 32),
        jobTimestamp: new Date(item.jobTimestamp),
        jobType: (item.jobType || 'PRINT').trim().toUpperCase().slice(0, 20),
        pages: Math.max(0, Number(item.pages) || 0),
        copies: Math.max(0, Number(item.copies) || 0),
        documentName: sanitizeDocumentName(item.documentName),
        sourceJobId: item.sourceJobId.trim().slice(0, 120),
      });
      await this.jobLogRepo.save(row);
      inserted++;
    }

    return { assetId: String(printer.assetId), inserted, skipped };
  }

  async ingestUserCounters(
    assetId: string,
    unitScope: UnitScope,
    counters: IngestUserCounterItemDto[],
  ) {
    const printer = await this.loadActivePrinter(assetId, unitScope);
    let upserted = 0;

    for (const item of counters) {
      const expediente = item.expediente.trim().slice(0, 32);
      const existing = await this.userCounterRepo.findOne({
        where: { assetId: String(printer.assetId), expediente },
      });

      const isVisitor = item.isVisitor ?? expediente === VISITOR_ACCOUNT_ID;
      if (existing) {
        existing.accountName = item.accountName?.trim().slice(0, 150) || existing.accountName;
        existing.isVisitor = isVisitor;
        existing.totalPages = String(Math.max(0, item.totalPages));
        existing.printPages = String(Math.max(0, item.printPages ?? item.totalPages));
        existing.copyPages = String(Math.max(0, item.copyPages ?? 0));
        if (item.quotaPages !== undefined) existing.quotaPages = item.quotaPages;
        existing.lastSyncedAt = new Date();
        await this.userCounterRepo.save(existing);
      } else {
        const row = this.userCounterRepo.create({
          assetId: String(printer.assetId),
          unitId: String(printer.unitId),
          expediente,
          accountName: item.accountName?.trim().slice(0, 150) || null,
          isVisitor,
          totalPages: String(Math.max(0, item.totalPages)),
          printPages: String(Math.max(0, item.printPages ?? item.totalPages)),
          copyPages: String(Math.max(0, item.copyPages ?? 0)),
          quotaPages: item.quotaPages ?? null,
          isActive: true,
          lastSyncedAt: new Date(),
        });
        await this.userCounterRepo.save(row);
      }
      upserted++;
    }

    return { assetId: String(printer.assetId), upserted };
  }

  async listUserCounters(unitScope: UnitScope) {
    const unitIds = normalizeUnitIds(unitScope);
    if (unitIds.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }
    return this.userCounterRepo.find({
      where: { unitId: In(unitIds) },
      order: { totalPages: 'DESC' },
      take: 250,
    });
  }

  async listJobLogs(unitScope: UnitScope, limit = 100) {
    const unitIds = normalizeUnitIds(unitScope);
    if (unitIds.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }
    return this.jobLogRepo.find({
      where: { unitId: In(unitIds) },
      order: { jobTimestamp: 'DESC' },
      take: Math.min(Math.max(1, limit), 500),
    });
  }
}
