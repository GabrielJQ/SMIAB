import {
  Injectable,
  Logger,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { MailerService } from '@nestjs-modules/mailer';
import * as crypto from 'crypto';
import puppeteer from 'puppeteer';
import pLimit from 'p-limit';
import { PrintControlPaperDelivery } from '../paper-control/entities/print-control-paper-delivery.entity';
import { PrintControlAccessory } from '../paper-control/entities/print-control-accessory.entity';
import { PrintControlDispatchLog } from '../paper-control/entities/print-control-dispatch-log.entity';
import { Printer } from '../printers/entities/printer.entity';
import { UnitTechnician } from '../printers/entities/unit-technician.entity';
import { SupabaseService } from '../../integrations/supabase/supabase.service';
import { normalizeUnitIds, type UnitScope } from '../../common/utils/unit-scope';
import { reconcileBoxDelivery } from '../paper-control/domain/reconciliation.engine';
import {
  buildApb2026DocumentHtml,
  escapeHtml,
  type Apb2026DocumentData,
} from './domain/apb-2026-template';
import {
  buildSitMonthlyConsolidation,
  dedupeEmails,
  type SitMonthlyConsolidationResult,
} from './domain/sit-projection';

@Injectable()
export class OfficialDocsService {
  private readonly logger = new Logger(OfficialDocsService.name);
  private readonly pdfLimit = pLimit(1); // Guardrail RAM: ~200 MB por instancia Chromium

  private static readonly DEFAULT_MESA_EMAIL =
    'mesadeservicio@alimentacionbienestar.gob.mx';
  private static readonly DEFAULT_SIT_EMAILS = [
    'lcalderond@alimentacionbienestar.gob.mx',
    'aortizm@alimentacionbienestar.gob.mx',
  ];

  constructor(
    @InjectRepository(PrintControlPaperDelivery)
    private readonly deliveryRepo: Repository<PrintControlPaperDelivery>,
    @InjectRepository(PrintControlAccessory)
    private readonly accessoryRepo: Repository<PrintControlAccessory>,
    @InjectRepository(PrintControlDispatchLog)
    private readonly dispatchLogRepo: Repository<PrintControlDispatchLog>,
    @InjectRepository(Printer)
    private readonly printerRepo: Repository<Printer>,
    @InjectRepository(UnitTechnician)
    private readonly unitTechRepo: Repository<UnitTechnician>,
    private readonly supabaseService: SupabaseService,
    private readonly mailerService: MailerService,
    private readonly configService: ConfigService,
  ) {}

  private isDryRunEnabled(): boolean {
    const raw = (this.configService.get<string>('OFFICIAL_MAIL_DRY_RUN') ?? 'true')
      .trim()
      .toLowerCase();
    return raw !== 'false';
  }

  private getMesaEmail(): string {
    return (
      this.configService.get<string>('OFFICIAL_MESA_EMAIL')?.trim().toLowerCase() ||
      OfficialDocsService.DEFAULT_MESA_EMAIL
    );
  }

  private getSitEmails(): string[] {
    const raw = this.configService.get<string>('OFFICIAL_SIT_EMAILS');
    if (!raw) return [...OfficialDocsService.DEFAULT_SIT_EMAILS];
    return dedupeEmails(raw.split(','));
  }

  private async resolveUnitCcEmails(
    unitId: string,
    extraEmails: Array<string | null | undefined>,
    excludeTo: string[],
  ): Promise<string[]> {
    const collected: Array<string | null | undefined> = [...extraEmails];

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
          const em = (u.email || '').trim().toLowerCase();
          if (
            em.endsWith('@alimentacionbienestar.gob.mx') ||
            em.endsWith('@diconsa.gob.mx')
          ) {
            collected.push(em);
          }
        }
      }
    } catch (err) {
      this.logger.debug(`Admin CC lookup fallback for unit ${unitId}: ${err?.message || err}`);
    }

    return dedupeEmails(collected, excludeTo);
  }

  private async loadDeliveryDocumentContext(deliveryId: string, unitScope: UnitScope) {
    const unitIds = normalizeUnitIds(unitScope);
    const delivery = await this.deliveryRepo.findOne({ where: { id: deliveryId } });
    if (!delivery) {
      throw new NotFoundException(`Entrega ${deliveryId} no encontrada`);
    }
    if (!unitIds.includes(String(delivery.unitId))) {
      throw new ForbiddenException('No tienes acceso a esta entrega (otra unidad)');
    }

    const printer = await this.printerRepo
      .createQueryBuilder('printer')
      .innerJoinAndSelect('printer.asset', 'asset')
      .leftJoinAndSelect('asset.assignments', 'assignment', 'assignment.is_current = true')
      .leftJoinAndSelect('assignment.employee', 'employee')
      .leftJoinAndSelect('printer.department', 'department')
      .leftJoinAndSelect('printer.unit', 'unit')
      .where('printer.assetId = :assetId', { assetId: String(delivery.assetId) })
      .getOne();

    if (!printer || !printer.asset) {
      throw new NotFoundException(`Equipo ${delivery.assetId} no encontrado`);
    }

    const accessory = await this.accessoryRepo.findOne({
      where: { assetId: String(delivery.assetId) },
    });

    const currentAssignment = printer.asset.assignments?.find(
      (a) => a.isCurrent !== false,
    );
    const emp = currentAssignment?.employee;
    const responsibleName = emp
      ? `${emp.nombre || ''} ${emp.apellido_pat || ''} ${emp.apellido_mat || ''}`.trim()
      : 'N/D';

    const dateLabel = new Date(delivery.deliveredAt || new Date()).toLocaleDateString(
      'es-MX',
      { day: '2-digit', month: 'long', year: 'numeric' },
    );

    const docData: Apb2026DocumentData = {
      unitName: printer.unit?.uninom || `Unidad ${delivery.unitId}`,
      departmentName: printer.department?.areanom || 'Sin área asignada',
      dateLabel,
      responsibleName,
      responsibleEmail: emp?.email || '',
      responsibleExpediente: emp?.expediente || 'N/D',
      assetId: String(printer.assetId),
      marca: printer.asset.marca || 'Kyocera',
      modelo: printer.asset.modelo || 'ECOSYS MA4000wifx',
      serie: printer.asset.serie || 'N/D',
      ipAddress: printer.ipPrinter || 'N/D',
      accessorySerial: accessory?.serialNumber || null,
      accessoryPartida: accessory?.partida ?? null,
      boxesDelivered: delivery.boxesDelivered,
      sheetsDelivered: delivery.sheetsDelivered,
      counterAtDelivery: Number(delivery.counterAtDelivery || 0),
      currentCounter: Number(printer.totalPagesPrinted || delivery.lastCounterObserved || 0),
      wasteSheetsReported: delivery.wasteSheetsReported || 0,
      reconciliationStatus: delivery.reconciliationStatus,
    };

    return { delivery, printer, docData };
  }

  async renderDeliveryHtml(deliveryId: string, unitScope: UnitScope): Promise<string> {
    const { docData } = await this.loadDeliveryDocumentContext(deliveryId, unitScope);
    return buildApb2026DocumentHtml(docData);
  }

  private async renderHtmlToPdfBuffer(html: string): Promise<{
    buffer: Buffer;
    format: 'pdf' | 'html-fallback';
  }> {
    return this.pdfLimit(async () => {
      let browser: any = null;
      try {
        const executablePath = this.configService.get<string>('PUPPETEER_EXECUTABLE_PATH');
        browser = await puppeteer.launch({
          headless: true,
          ...(executablePath ? { executablePath } : {}),
          args: ['--no-sandbox', '--disable-setuid-sandbox'],
        });
        const page = await browser.newPage();
        await page.setContent(html, { waitUntil: 'networkidle0' });
        const pdfUint8 = await page.pdf({
          format: 'A4',
          printBackground: true,
          margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' },
        });
        return { buffer: Buffer.from(pdfUint8), format: 'pdf' as const };
      } catch (err) {
        this.logger.warn(
          `Puppeteer PDF no disponible en este entorno; usando fallback HTML verificable: ${err?.message || err}`,
        );
        return { buffer: Buffer.from(html, 'utf8'), format: 'html-fallback' as const };
      } finally {
        if (browser) {
          await browser.close().catch(() => undefined);
        }
      }
    });
  }

  private async renderDeliveryPdfFromContext(
    delivery: PrintControlPaperDelivery,
    docData: Apb2026DocumentData,
  ) {
    const prelimHtml = buildApb2026DocumentHtml(docData);
    const { buffer, format } = await this.renderHtmlToPdfBuffer(prelimHtml);
    const pdfSha256 = crypto.createHash('sha256').update(buffer).digest('hex');

    return {
      deliveryId: String(delivery.id),
      fileName: `Registro_Distribucion_Papel_APB2026_${delivery.assetId}_${delivery.id}.${format === 'pdf' ? 'pdf' : 'html'}`,
      mimeType: format === 'pdf' ? 'application/pdf' : 'text/html; charset=utf-8',
      format,
      buffer,
      pdfSha256,
      docData,
    };
  }

  async generateDeliveryPdf(deliveryId: string, unitScope: UnitScope) {
    const { delivery, docData } = await this.loadDeliveryDocumentContext(
      deliveryId,
      unitScope,
    );
    return this.renderDeliveryPdfFromContext(delivery, docData);
  }

  async dispatchDeliveryPdf(deliveryId: string, unitScope: UnitScope) {
    // Authorization check MUST run before reading dispatch_log to prevent cross-unit IDOR (CONSTITUTION P7).
    const { delivery, docData } = await this.loadDeliveryDocumentContext(
      deliveryId,
      unitScope,
    );

    const idempotencyKey = `apb2026:delivery:${deliveryId}`;
    const existing = await this.dispatchLogRepo.findOne({
      where: { idempotencyKey },
    });
    if (existing && existing.status === 'SENT') {
      return {
        alreadyDispatched: true,
        dryRun: existing.dryRun,
        pdfSha256: existing.pdfSha256,
        log: existing,
      };
    }

    const rendered = await this.renderDeliveryPdfFromContext(delivery, docData);
    const toList = [this.getMesaEmail()];
    const ccList = await this.resolveUnitCcEmails(
      String(delivery.unitId),
      [docData.responsibleEmail],
      toList,
    );
    const subject = `Registro de Distribución de Papel APB 2026 — ${docData.unitName} / ${docData.departmentName} (Asset ${docData.assetId})`;
    const dryRun = this.isDryRunEnabled();

    let messageId: string | null = null;
    let status = 'DRY_RUN';
    let errorMessage: string | null = null;

    if (!dryRun) {
      try {
        const info: any = await this.mailerService.sendMail({
          to: toList,
          cc: ccList,
          subject,
          html: `<p>Se adjunta el formato oficial <strong>Registro de Distribución de Papel (APB 2026)</strong> y estadística del equipo.</p><p>Unidad: ${escapeHtml(docData.unitName)} | Área: ${escapeHtml(docData.departmentName)} | Serie: ${escapeHtml(docData.serie)} | SHA-256: <code>${escapeHtml(rendered.pdfSha256)}</code></p>`,
          attachments: [
            {
              filename: rendered.fileName,
              content: rendered.buffer,
              contentType: rendered.mimeType,
            },
          ],
        });
        messageId = info?.messageId || null;
        status = 'SENT';
      } catch (err) {
        status = 'FAILED';
        errorMessage = err?.message || String(err);
      }
    }

    const logRecord = existing
      ? Object.assign(existing, {
          pdfSha256: rendered.pdfSha256,
          toList,
          ccList,
          subject,
          messageId,
          dryRun,
          status,
          errorMessage,
          sentAt: new Date(),
        })
      : this.dispatchLogRepo.create({
          unitId: String(delivery.unitId),
          deliveryId: String(delivery.id),
          dispatchType: 'APB_2026_PDF',
          periodKey: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`,
          idempotencyKey,
          pdfSha256: rendered.pdfSha256,
          toList,
          ccList,
          subject,
          messageId,
          dryRun,
          status,
          errorMessage,
          sentAt: new Date(),
        });

    const saved = await this.dispatchLogRepo.save(logRecord);
    return {
      alreadyDispatched: false,
      dryRun,
      pdfSha256: rendered.pdfSha256,
      format: rendered.format,
      log: saved,
    };
  }

  async getSitMonthlyConsolidation(
    unitScope: UnitScope,
    year: number,
    month: number,
  ): Promise<SitMonthlyConsolidationResult[]> {
    const unitIds = normalizeUnitIds(unitScope);
    if (unitIds.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }

    const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
    const end = new Date(Date.UTC(year, month, 1, 0, 0, 0));

    const results: SitMonthlyConsolidationResult[] = [];

    for (const uid of unitIds) {
      const activePrintersCount = await this.printerRepo
        .createQueryBuilder('printer')
        .innerJoin('printer.asset', 'asset')
        .where('printer.unitId = :unitId', { unitId: uid })
        .andWhere("UPPER(COALESCE(asset.estado, '')) <> 'BAJA'")
        .getCount();

      const allDeliveries = await this.deliveryRepo.find({
        where: { unitId: uid },
      });
      const periodDeliveries = allDeliveries.filter((d) => {
        const dt = new Date(d.deliveredAt);
        return dt >= start && dt < end;
      });

      const metrics = periodDeliveries.map((d) => {
        const rec = reconcileBoxDelivery({
          sheetsDelivered: d.sheetsDelivered,
          counterAtDelivery: Number(d.counterAtDelivery || 0),
          currentCounter: Number(d.lastCounterObserved || d.counterAtDelivery || 0),
          wasteSheetsReported: d.wasteSheetsReported || 0,
        });
        return {
          boxesDelivered: d.boxesDelivered,
          sheetsDelivered: d.sheetsDelivered,
          sheetsConsumed: rec.sheetsConsumed,
          wasteSheetsReported: d.wasteSheetsReported || 0,
        };
      });

      const samplePrinter = await this.printerRepo
        .createQueryBuilder('printer')
        .leftJoinAndSelect('printer.unit', 'unit')
        .where('printer.unitId = :unitId', { unitId: uid })
        .getOne();

      results.push(
        buildSitMonthlyConsolidation({
          year,
          month,
          unitId: uid,
          unitName: samplePrinter?.unit?.uninom || `Unidad ${uid}`,
          activePrintersCount,
          deliveries: metrics,
        }),
      );
    }

    return results;
  }

  async dispatchSitMonthlyReport(unitScope: UnitScope, year: number, month: number) {
    const consolidations = await this.getSitMonthlyConsolidation(unitScope, year, month);
    const toList = this.getSitEmails();
    const dryRun = this.isDryRunEnabled();
    const dispatched: any[] = [];

    for (const item of consolidations) {
      const idempotencyKey = `sit:${item.unitId}:${item.periodKey}`;
      const existing = await this.dispatchLogRepo.findOne({ where: { idempotencyKey } });
      if (existing && existing.status === 'SENT') {
        dispatched.push({ unitId: item.unitId, alreadyDispatched: true, log: existing });
        continue;
      }

      const ccList = await this.resolveUnitCcEmails(item.unitId, [], toList);
      const subject = `Consolidado Mensual de Papel y Requerimiento en Cajas (${item.periodKey}) — ${item.unitName}`;
      const bodyHtml = `<h2>Consolidado Mensual SIT — ${escapeHtml(item.unitName)} (${escapeHtml(item.periodKey)})</h2>
        <ul>
          <li>Equipos activos: ${item.activePrintersCount}</li>
          <li>Cajas entregadas en periodo: ${item.boxesDelivered} (${item.sheetsDelivered.toLocaleString('es-MX')} hojas)</li>
          <li>Consumo observado SNMP: ${item.sheetsConsumed.toLocaleString('es-MX')} hojas</li>
          <li>Merma declarada: ${item.wasteSheetsReported.toLocaleString('es-MX')} hojas</li>
          <li>Factor estacional aplicado (${item.nextYear}-${String(item.nextMonth).padStart(2, '0')}): x${item.seasonalFactor}</li>
          <li><strong>Requerimiento sugerido mes siguiente: ${item.recommendedBoxesNextMonth} caja(s)</strong></li>
        </ul>`;
      const payloadSha256 = crypto.createHash('sha256').update(bodyHtml).digest('hex');

      let messageId: string | null = null;
      let status = 'DRY_RUN';
      let errorMessage: string | null = null;

      if (!dryRun) {
        try {
          const info: any = await this.mailerService.sendMail({
            to: toList,
            cc: ccList,
            subject,
            html: bodyHtml,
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
            toList,
            ccList,
            subject,
            messageId,
            dryRun,
            status,
            errorMessage,
            sentAt: new Date(),
          })
        : this.dispatchLogRepo.create({
            unitId: item.unitId,
            deliveryId: null,
            dispatchType: 'SIT_MONTHLY',
            periodKey: item.periodKey,
            idempotencyKey,
            pdfSha256: payloadSha256,
            toList,
            ccList,
            subject,
            messageId,
            dryRun,
            status,
            errorMessage,
            sentAt: new Date(),
          });

      const saved = await this.dispatchLogRepo.save(record);
      dispatched.push({
        unitId: item.unitId,
        alreadyDispatched: false,
        dryRun,
        consolidation: item,
        log: saved,
      });
    }

    return { dryRun, items: dispatched };
  }

  async listDispatchLogs(unitScope: UnitScope) {
    const unitIds = normalizeUnitIds(unitScope);
    if (unitIds.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }
    return this.dispatchLogRepo.find({
      where: { unitId: In(unitIds) },
      order: { sentAt: 'DESC' },
      take: 100,
    });
  }
}
