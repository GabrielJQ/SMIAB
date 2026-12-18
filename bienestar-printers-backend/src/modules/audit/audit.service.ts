import {
  Injectable,
  Logger,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { MailerService } from '@nestjs-modules/mailer';
import * as crypto from 'crypto';
import { PrintControlAuditAlert } from './entities/print-control-audit-alert.entity';
import { PrintControlPaperDelivery } from '../paper-control/entities/print-control-paper-delivery.entity';
import { PrintControlDispatchLog } from '../paper-control/entities/print-control-dispatch-log.entity';
import { PrintControlJobLog } from '../kyocera-accounting/entities/print-control-job-log.entity';
import { PrintControlUserCounter } from '../kyocera-accounting/entities/print-control-user-counter.entity';
import { Printer } from '../printers/entities/printer.entity';
import { UnitTechnician } from '../printers/entities/unit-technician.entity';
import { SupabaseService } from '../../integrations/supabase/supabase.service';
import { normalizeUnitIds, type UnitScope } from '../../common/utils/unit-scope';
import { getMexicoCityDate, MEXICO_CITY_TZ } from '../../common/utils/mexico-time';
import { dedupeEmails } from '../official-docs/domain/sit-projection';
import { escapeHtml } from '../official-docs/domain/apb-2026-template';
import { reconcileBoxDelivery } from '../paper-control/domain/reconciliation.engine';
import {
  evaluateAuditRules,
  groupUnitReportsByRecipient,
  type AuditRuleCode,
  type AuditSeverity,
  type UnitAlertBundle,
} from './domain/audit-rules.engine';
import type { ReviewAuditAlertDto } from './dto/review-audit-alert.dto';

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectRepository(PrintControlAuditAlert)
    private readonly alertRepo: Repository<PrintControlAuditAlert>,
    @InjectRepository(PrintControlPaperDelivery)
    private readonly deliveryRepo: Repository<PrintControlPaperDelivery>,
    @InjectRepository(PrintControlDispatchLog)
    private readonly dispatchLogRepo: Repository<PrintControlDispatchLog>,
    @InjectRepository(PrintControlJobLog)
    private readonly jobLogRepo: Repository<PrintControlJobLog>,
    @InjectRepository(PrintControlUserCounter)
    private readonly userCounterRepo: Repository<PrintControlUserCounter>,
    @InjectRepository(Printer)
    private readonly printerRepo: Repository<Printer>,
    @InjectRepository(UnitTechnician)
    private readonly unitTechRepo: Repository<UnitTechnician>,
    private readonly supabaseService: SupabaseService,
    private readonly mailerService: MailerService,
    private readonly configService: ConfigService,
  ) {}

  private isDryRun(): boolean {
    return (this.configService.get<string>('AUDIT_MAIL_DRY_RUN') ?? 'true')
      .trim()
      .toLowerCase() !== 'false';
  }

  private getConfiguredAuditUnitIds(): string[] {
    const raw =
      this.configService.get<string>('AUDIT_UNIT_IDS') ||
      this.configService.get<string>('SNMP_UNIT_IDS') ||
      '';
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean),
      ),
    );
  }

  /**
   * Resolves dynamic U.O. IT recipients per ADR-005:
   * 1) active unit_technicians
   * 2) users(role='admin', unit_id) with institutional domain
   * 3) fallback active employees in INFORMATICA department of that unit
   */
  async resolveUnitAuditRecipients(unitId: string): Promise<string[]> {
    const collected: Array<string | null | undefined> = [];

    const techs = await this.unitTechRepo
      .createQueryBuilder('ut')
      .innerJoinAndSelect('ut.employee', 'employee')
      .where('ut.unit_id = :unitId', { unitId: String(unitId) })
      .andWhere('ut.is_active = true')
      .getMany();

    for (const t of techs) {
      collected.push(t.employee?.email);
    }

    try {
      const client = this.supabaseService.getAdminClient();
      const { data: adminUsers } = await client
        .from('users')
        .select('email')
        .eq('unit_id', unitId)
        .eq('role', 'admin');

      if (Array.isArray(adminUsers)) {
        for (const u of adminUsers as any[]) {
          const email = (u.email || '').trim().toLowerCase();
          if (
            email.endsWith('@alimentacionbienestar.gob.mx') ||
            email.endsWith('@diconsa.gob.mx')
          ) {
            collected.push(email);
          }
        }
      }
    } catch (err) {
      this.logger.debug(`Audit admin recipient lookup fallback for unit ${unitId}: ${err?.message || err}`);
    }

    const primaryEmails = dedupeEmails(collected);
    if (primaryEmails.length > 0) {
      return primaryEmails;
    }

    // Tier 3 fallback (ADR-005): active employees in INFORMATICA department of the unit
    try {
      const client = this.supabaseService.getAdminClient();
      const { data: depts } = await client
        .from('departments')
        .select('id, areanom')
        .eq('unit_id', unitId);

      const itDeptIds = Array.isArray(depts)
        ? (depts as any[])
            .filter((d) => {
              const name = (d.areanom || '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toUpperCase();
              return name.includes('INFORMATICA');
            })
            .map((d) => d.id)
        : [];

      if (itDeptIds.length > 0) {
        const { data: itEmployees } = await client
          .from('employees')
          .select('email, status')
          .in('department_id', itDeptIds);

        if (Array.isArray(itEmployees)) {
          for (const emp of itEmployees as any[]) {
            const st = (emp.status || '').trim().toLowerCase();
            if (st && st !== 'activo') continue;
            collected.push(emp.email);
          }
        }
      }
    } catch (err) {
      this.logger.debug(`Audit INFORMATICA fallback failed for unit ${unitId}: ${err?.message || err}`);
    }

    return dedupeEmails(collected);
  }

  @OnEvent('paper.reconciliation.mismatch', { async: true })
  async handlePaperMismatchEvent(payload: {
    deliveryId: string;
    assetId: string;
    unitId: string;
    status: 'EARLY_REQUEST_MISMATCH' | 'UNTRACKED_SURPLUS';
    reconciliation: { sheetsDelivered: number; sheetsAccounted: number };
  }) {
    try {
      const candidates = evaluateAuditRules({
        now: new Date(),
        unitId: String(payload.unitId),
        printers: [],
        deliveries: [
          {
            id: String(payload.deliveryId),
            assetId: String(payload.assetId),
            reconciliationStatus: payload.status,
            sheetsDelivered: payload.reconciliation.sheetsDelivered,
            sheetsAccounted: payload.reconciliation.sheetsAccounted,
          },
        ],
        userCounters: [],
        jobLogs: [],
      });

      for (const c of candidates) {
        const exists = await this.alertRepo.findOne({ where: { dedupeKey: c.dedupeKey } });
        if (!exists) {
          await this.alertRepo.save(this.alertRepo.create({ ...c, status: 'OPEN' }));
        }
      }
    } catch (err) {
      this.logger.warn(`Error registrando alerta AUD-07 para delivery ${payload.deliveryId}: ${err?.message || err}`);
    }
  }

  async evaluateUnits(unitScope: UnitScope) {
    const unitIds = normalizeUnitIds(unitScope);
    if (unitIds.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }

    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
    let created = 0;
    let skipped = 0;

    for (const unitId of unitIds) {
      const [printers, deliveries, userCounters, jobLogs] = await Promise.all([
        this.printerRepo
          .createQueryBuilder('printer')
          .innerJoinAndSelect('printer.asset', 'asset')
          .where('printer.unitId = :unitId', { unitId })
          .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
          .getMany(),
        this.deliveryRepo.find({
          where: {
            unitId,
            reconciliationStatus: In(['EARLY_REQUEST_MISMATCH', 'UNTRACKED_SURPLUS']),
          },
          order: { updatedAt: 'DESC' },
          take: 100,
        }),
        this.userCounterRepo.find({
          where: { unitId, isActive: true },
        }),
        this.jobLogRepo.find({
          where: { unitId, jobTimestamp: MoreThanOrEqual(sevenDaysAgo) },
          order: { jobTimestamp: 'ASC' },
        }),
      ]);

      const candidates = evaluateAuditRules({
        now,
        unitId,
        printers: printers.map((p) => ({
          assetId: String(p.assetId),
          name: p.namePrinter || p.ipPrinter,
          estado: p.asset?.estado || 'OPERACION',
          lastReadAt: p.lastReadAt,
        })),
        deliveries: deliveries.map((d) => {
          const rec = reconcileBoxDelivery({
            sheetsDelivered: d.sheetsDelivered,
            counterAtDelivery: Number(d.counterAtDelivery || 0),
            currentCounter: Number(d.lastCounterObserved || d.counterAtDelivery || 0),
            wasteSheetsReported: d.wasteSheetsReported || 0,
          });
          return {
            id: String(d.id),
            assetId: String(d.assetId),
            reconciliationStatus: d.reconciliationStatus,
            sheetsDelivered: d.sheetsDelivered,
            sheetsAccounted: rec.sheetsAccounted,
          };
        }),
        userCounters: userCounters.map((c) => ({
          assetId: String(c.assetId),
          expediente: c.expediente,
          accountName: c.accountName,
          totalPages: Number(c.totalPages || 0),
          quotaPages: c.quotaPages,
          isVisitor: c.isVisitor,
        })),
        jobLogs: jobLogs.map((j) => ({
          id: String(j.id),
          assetId: String(j.assetId),
          expediente: j.expediente,
          jobTimestamp: j.jobTimestamp,
          jobType: j.jobType,
          pages: j.pages,
          copies: j.copies,
          documentName: j.documentName,
        })),
      });

      for (const candidate of candidates) {
        const existing = await this.alertRepo.findOne({
          where: { dedupeKey: candidate.dedupeKey },
        });
        if (existing) {
          skipped++;
          continue;
        }
        await this.alertRepo.save(
          this.alertRepo.create({
            ...candidate,
            status: 'OPEN',
          }),
        );
        created++;
      }
    }

    return { evaluatedUnits: unitIds, created, skipped };
  }

  async listAlerts(
    unitScope: UnitScope,
    filters?: { status?: 'OPEN' | 'REVIEWED' | 'DISMISSED'; severity?: AuditSeverity; ruleCode?: AuditRuleCode },
  ) {
    const unitIds = normalizeUnitIds(unitScope);
    if (unitIds.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }

    const where: any = { unitId: In(unitIds) };
    if (filters?.status) where.status = filters.status;
    if (filters?.severity) where.severity = filters.severity;
    if (filters?.ruleCode) where.ruleCode = filters.ruleCode;

    return this.alertRepo.find({
      where,
      order: { createdAt: 'DESC' },
      take: 250,
    });
  }

  async reviewAlert(
    alertId: string,
    unitScope: UnitScope,
    dto: ReviewAuditAlertDto,
    reviewerEmail?: string,
  ) {
    const unitIds = normalizeUnitIds(unitScope);
    const alert = await this.alertRepo.findOne({ where: { id: alertId } });
    if (!alert) {
      throw new NotFoundException(`Alerta de auditoría ${alertId} no encontrada`);
    }
    if (!unitIds.includes(String(alert.unitId))) {
      throw new ForbiddenException('No tienes acceso a esta alerta (otra unidad)');
    }

    alert.status = dto.status;
    alert.resolutionNotes = dto.resolutionNotes?.trim() || null;
    alert.reviewedBy = reviewerEmail?.trim().toLowerCase() || null;
    alert.reviewedAt = new Date();

    return this.alertRepo.save(alert);
  }

  async dispatchBiweeklyReport(unitScope?: UnitScope) {
    const unitIds = unitScope ? normalizeUnitIds(unitScope) : [];
    const openAlerts = await this.alertRepo.find({
      where: unitIds.length > 0 ? { unitId: In(unitIds), status: 'OPEN' } : { status: 'OPEN' },
      order: { createdAt: 'DESC' },
    });

    const unitSet = new Set(openAlerts.map((a) => String(a.unitId)));
    const bundles: UnitAlertBundle[] = [];

    for (const uid of unitSet) {
      const recipients = await this.resolveUnitAuditRecipients(uid);
      const samplePrinter = await this.printerRepo
        .createQueryBuilder('printer')
        .leftJoinAndSelect('printer.unit', 'unit')
        .where('printer.unitId = :unitId', { unitId: uid })
        .getOne();

      bundles.push({
        unitId: uid,
        unitName: samplePrinter?.unit?.uninom || `Unidad ${uid}`,
        recipients,
        alerts: openAlerts.filter((a) => String(a.unitId) === uid),
      });
    }

    const consolidated = groupUnitReportsByRecipient(bundles);
    const mx = getMexicoCityDate();
    const periodKey = `${mx.getFullYear()}-${String(mx.getMonth() + 1).padStart(2, '0')}-${String(mx.getDate()).padStart(2, '0')}`;
    const dryRun = this.isDryRun();
    const results: any[] = [];

    for (const report of consolidated) {
      const idempotencyKey = `biweekly:${report.recipient}:${periodKey}`;
      const existing = await this.dispatchLogRepo.findOne({ where: { idempotencyKey } });
      if (existing && existing.status === 'SENT') {
        results.push({ recipient: report.recipient, alreadyDispatched: true, log: existing });
        continue;
      }

      const unitNamesLabel = report.sections.map((s) => s.unitName).join(' + ');
      const subject = `[SMIAB Auditoría Bisemanal] Reporte preventivo — ${unitNamesLabel} (${periodKey})`;
      const htmlSections = report.sections
        .map(
          (section) => `<h3>Unidad Operativa: ${escapeHtml(section.unitName)} (${section.alerts.length} alerta(s))</h3>
          <ul>${section.alerts
            .map(
              (a) =>
                `<li><strong>[${escapeHtml(a.ruleCode)} / ${escapeHtml(a.severity)}]</strong> ${escapeHtml(a.summary)}</li>`,
            )
            .join('')}</ul>`,
        )
        .join('');

      const html = `<h2>SMIAB — Reporte Concentrado Bisemanal de Auditoría Preventiva</h2>
        <p><em>Nota de gobernanza (Constitución P5): Estas alertas son exclusivamente insumos informativos para revisión humana del Enlace Informático; no constituyen sanciones automáticas.</em></p>
        ${htmlSections}`;

      const payloadSha256 = crypto.createHash('sha256').update(html).digest('hex');

      let messageId: string | null = null;
      let status = 'DRY_RUN';
      let errorMessage: string | null = null;

      if (!dryRun) {
        try {
          const info: any = await this.mailerService.sendMail({
            to: [report.recipient],
            subject,
            html,
          });
          messageId = info?.messageId || null;
          status = 'SENT';
        } catch (err) {
          status = 'FAILED';
          errorMessage = err?.message || String(err);
        }
      }

      const record = existing
        ? Object.assign(existing, {
            pdfSha256: payloadSha256,
            subject,
            messageId,
            dryRun,
            status,
            errorMessage,
            sentAt: new Date(),
          })
        : this.dispatchLogRepo.create({
            unitId: report.sections[0]?.unitId || null,
            deliveryId: null,
            dispatchType: 'BIWEEKLY_AUDIT',
            periodKey,
            idempotencyKey,
            pdfSha256: payloadSha256,
            toList: [report.recipient],
            ccList: [],
            subject,
            messageId,
            dryRun,
            status,
            errorMessage,
            sentAt: new Date(),
          });

      const saved = await this.dispatchLogRepo.save(record);

      if (status === 'SENT') {
        const alertIds = report.sections
          .flatMap((s) => s.alerts)
          .map((a) => a.id)
          .filter(Boolean) as string[];
        if (alertIds.length > 0) {
          await this.alertRepo.update({ id: In(alertIds) }, { dispatchedAt: new Date() });
        }
      }

      results.push({
        recipient: report.recipient,
        units: report.sections.map((s) => ({ unitId: s.unitId, unitName: s.unitName, count: s.alerts.length })),
        alreadyDispatched: false,
        dryRun,
        log: saved,
      });
    }

    return { dryRun, periodKey, dispatches: results };
  }

  async runScheduledBiweeklyCycle() {
    let scopedUnits = this.getConfiguredAuditUnitIds();
    if (scopedUnits.length === 0) {
      // Compatibilidad heredada si no se configuró AUDIT_UNIT_IDS ni SNMP_UNIT_IDS:
      // evalúa todas las unidades con impresoras activas antes de despachar.
      const rows = await this.printerRepo
        .createQueryBuilder('printer')
        .innerJoin('printer.asset', 'asset')
        .select('DISTINCT printer.unitId', 'unitId')
        .where("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
        .getRawMany();
      scopedUnits = rows
        .map((r: any) => (r.unitId !== null && r.unitId !== undefined ? String(r.unitId) : ''))
        .filter(Boolean);
    }

    if (scopedUnits.length > 0) {
      await this.evaluateUnits(scopedUnits);
      return this.dispatchBiweeklyReport(scopedUnits);
    }
    return this.dispatchBiweeklyReport();
  }

  /**
   * Cron bisemanal oficial (ADR-005): Martes 08:30 hora Centro.
   */
  @Cron('30 8 * * 2', { timeZone: MEXICO_CITY_TZ })
  async scheduledTuesdayAudit() {
    this.logger.log('Ejecutando ciclo bisemanal de auditoría (Martes 08:30 MX)...');
    await this.runScheduledBiweeklyCycle();
  }

  /**
   * Cron bisemanal oficial (ADR-005): Viernes 14:30 hora Centro.
   */
  @Cron('30 14 * * 5', { timeZone: MEXICO_CITY_TZ })
  async scheduledFridayAudit() {
    this.logger.log('Ejecutando ciclo bisemanal de auditoría (Viernes 14:30 MX)...');
    await this.runScheduledBiweeklyCycle();
  }
}
