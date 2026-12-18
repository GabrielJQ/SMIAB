import { getMexicoCityDate } from '../../../common/utils/mexico-time';
import { VISITOR_ACCOUNT_ID } from '../../kyocera-accounting/domain/account-provisioning.engine';

export type AuditRuleCode =
  | 'AUD-01'
  | 'AUD-02'
  | 'AUD-03'
  | 'AUD-04'
  | 'AUD-05'
  | 'AUD-06'
  | 'AUD-07';

export type AuditSeverity = 'HIGH' | 'MEDIUM' | 'INFO' | 'OPERATIONAL';

export interface AuditCandidateAlert {
  unitId: string;
  assetId: string | null;
  deliveryId: string | null;
  expediente: string | null;
  ruleCode: AuditRuleCode;
  severity: AuditSeverity;
  summary: string;
  evidence: Record<string, unknown>;
  dedupeKey: string;
}

export interface AuditEvaluationInput {
  now: Date;
  unitId: string;
  printers: Array<{
    assetId: string;
    name: string;
    estado: string;
    lastReadAt: Date | null;
  }>;
  deliveries: Array<{
    id: string;
    assetId: string;
    reconciliationStatus: string;
    sheetsDelivered: number;
    sheetsAccounted: number;
  }>;
  userCounters: Array<{
    assetId: string;
    expediente: string;
    accountName?: string | null;
    totalPages: number;
    quotaPages?: number | null;
    isVisitor?: boolean;
  }>;
  jobLogs: Array<{
    id: string;
    assetId: string;
    expediente: string;
    jobTimestamp: Date;
    jobType: string;
    pages: number;
    copies: number;
    documentName?: string | null;
  }>;
  keywords?: string[];
  copyBurstThreshold?: number;
  copyBurstWindowMinutes?: number;
  offlineHoursThreshold?: number;
}

export const DEFAULT_INDICATIVE_KEYWORDS = [
  'tarea',
  'primaria',
  'secundaria',
  'catalogo',
  'catálogo',
  'ropa',
  'zapatos',
  'invitacion',
  'invitación',
  'boleto',
  'receta',
  'examen',
  'cv',
  'curriculum',
  'currículum',
];

function formatDateKey(d: Date): string {
  const mx = getMexicoCityDate(d);
  return `${mx.getFullYear()}-${String(mx.getMonth() + 1).padStart(2, '0')}-${String(mx.getDate()).padStart(2, '0')}`;
}

/**
 * Pure explainable audit rules engine (AUD-01 through AUD-07).
 * CONSTITUTION P5: Strictly informative human-review alerts; NEVER automatic sanctions.
 * Reference: ADR-005.
 */
export function evaluateAuditRules(input: AuditEvaluationInput): AuditCandidateAlert[] {
  const alerts: AuditCandidateAlert[] = [];
  const seenKeys = new Set<string>();
  const dayKey = formatDateKey(input.now);
  const keywords = (input.keywords || DEFAULT_INDICATIVE_KEYWORDS).map((k) =>
    k.trim().toLowerCase(),
  );
  const copyBurstThreshold = input.copyBurstThreshold ?? 30;
  const copyBurstWindowMs = (input.copyBurstWindowMinutes ?? 10) * 60 * 1000;
  const offlineThresholdMs = (input.offlineHoursThreshold ?? 48) * 3600 * 1000;

  const pushAlert = (alert: AuditCandidateAlert) => {
    if (seenKeys.has(alert.dedupeKey)) return;
    seenKeys.add(alert.dedupeKey);
    alerts.push(alert);
  };

  // AUD-01: Volumen atípico por usuario (> media + 2σ o > cuota asignada)
  const nonVisitorCounters = input.userCounters.filter(
    (c) => !c.isVisitor && c.expediente !== VISITOR_ACCOUNT_ID && c.totalPages > 0,
  );
  let mean = 0;
  let stdDev = 0;
  if (nonVisitorCounters.length >= 3) {
    mean =
      nonVisitorCounters.reduce((acc, c) => acc + c.totalPages, 0) /
      nonVisitorCounters.length;
    const variance =
      nonVisitorCounters.reduce((acc, c) => acc + Math.pow(c.totalPages - mean, 2), 0) /
      nonVisitorCounters.length;
    stdDev = Math.sqrt(variance);
  }
  const statisticalThreshold =
    nonVisitorCounters.length >= 3 && stdDev > 0 ? mean + 2 * stdDev : null;

  for (const counter of nonVisitorCounters) {
    const exceedsQuota =
      counter.quotaPages !== null &&
      counter.quotaPages !== undefined &&
      counter.quotaPages > 0 &&
      counter.totalPages > counter.quotaPages;
    const exceedsStats =
      statisticalThreshold !== null && counter.totalPages > statisticalThreshold;

    if (exceedsQuota || exceedsStats) {
      pushAlert({
        unitId: input.unitId,
        assetId: counter.assetId,
        deliveryId: null,
        expediente: counter.expediente,
        ruleCode: 'AUD-01',
        severity: 'HIGH',
        summary: `Volumen atípico para expediente ${counter.expediente} (${counter.totalPages} págs.) — Revisión humana sugerida.`,
        evidence: {
          totalPages: counter.totalPages,
          quotaPages: counter.quotaPages ?? null,
          areaMean: Number(mean.toFixed(1)),
          areaStdDev: Number(stdDev.toFixed(1)),
          exceedsQuota,
          exceedsStats,
        },
        dedupeKey: `AUD-01:${input.unitId}:${counter.assetId}:${counter.expediente}:${dayKey}`,
      });
    }
  }

  // AUD-05: Uso de cuenta VISITANTE_CONTROLADO (> 0 páginas)
  for (const counter of input.userCounters) {
    if (
      (counter.isVisitor || counter.expediente === VISITOR_ACCOUNT_ID) &&
      counter.totalPages > 0
    ) {
      pushAlert({
        unitId: input.unitId,
        assetId: counter.assetId,
        deliveryId: null,
        expediente: counter.expediente,
        ruleCode: 'AUD-05',
        severity: 'INFO',
        summary: `Consumo detectado en cuenta VISITANTE_CONTROLADO (${counter.totalPages} págs.) — Revisión humana sugerida.`,
        evidence: {
          totalPages: counter.totalPages,
          quotaPages: counter.quotaPages ?? null,
        },
        dedupeKey: `AUD-05:${input.unitId}:${counter.assetId}:${counter.totalPages}:${dayKey}`,
      });
    }
  }

  // AUD-02 (fuera de horario 07:30-18:30 MX o fin de semana) y AUD-04 (palabras clave orientativas)
  for (const job of input.jobLogs) {
    const mx = getMexicoCityDate(new Date(job.jobTimestamp));
    const day = mx.getDay();
    const minutesOfDay = mx.getHours() * 60 + mx.getMinutes();
    const isWeekend = day === 0 || day === 6;
    const isOutsideHours = minutesOfDay < 7 * 60 + 30 || minutesOfDay > 18 * 60 + 30;

    if (isWeekend || isOutsideHours) {
      pushAlert({
        unitId: input.unitId,
        assetId: job.assetId,
        deliveryId: null,
        expediente: job.expediente,
        ruleCode: 'AUD-02',
        severity: 'MEDIUM',
        summary: `Actividad fuera de horario laboral para expediente ${job.expediente} (${isWeekend ? 'fin de semana' : `${String(mx.getHours()).padStart(2, '0')}:${String(mx.getMinutes()).padStart(2, '0')} MX`}) — Revisión humana sugerida.`,
        evidence: {
          jobId: job.id,
          jobType: job.jobType,
          pages: job.pages,
          copies: job.copies,
          jobTimestamp: new Date(job.jobTimestamp).toISOString(),
        },
        dedupeKey: `AUD-02:${input.unitId}:${job.assetId}:${job.id}`,
      });
    }

    if (job.documentName) {
      const normalized = job.documentName.toLowerCase();
      const matched = keywords.find((kw) => kw && normalized.includes(kw));
      if (matched) {
        pushAlert({
          unitId: input.unitId,
          assetId: job.assetId,
          deliveryId: null,
          expediente: job.expediente,
          ruleCode: 'AUD-04',
          severity: 'INFO',
          summary: `Coincidencia orientativa ("${matched}") en nombre de archivo para expediente ${job.expediente} — Revisión humana sugerida.`,
          evidence: {
            jobId: job.id,
            matchedKeyword: matched,
            documentName: job.documentName.slice(0, 120),
          },
          dedupeKey: `AUD-04:${input.unitId}:${job.assetId}:${job.id}`,
        });
      }
    }
  }

  // AUD-03: Ráfaga de fotocopiado >= 30 copias en 10 minutos bajo un mismo expediente
  const copyJobsByUser = new Map<string, typeof input.jobLogs>();
  for (const job of input.jobLogs) {
    if ((job.jobType || '').toUpperCase() !== 'COPY') continue;
    const key = `${job.assetId}:${job.expediente}`;
    const list = copyJobsByUser.get(key) || [];
    list.push(job);
    copyJobsByUser.set(key, list);
  }

  for (const [, jobs] of copyJobsByUser.entries()) {
    const sorted = [...jobs].sort(
      (a, b) => new Date(a.jobTimestamp).getTime() - new Date(b.jobTimestamp).getTime(),
    );
    for (let i = 0; i < sorted.length; i++) {
      const startMs = new Date(sorted[i].jobTimestamp).getTime();
      let windowCopies = 0;
      for (let j = i; j < sorted.length; j++) {
        const curMs = new Date(sorted[j].jobTimestamp).getTime();
        if (curMs - startMs <= copyBurstWindowMs) {
          windowCopies += Math.max(sorted[j].copies || 0, sorted[j].pages || 0);
        }
      }
      if (windowCopies >= copyBurstThreshold) {
        const first = sorted[i];
        pushAlert({
          unitId: input.unitId,
          assetId: first.assetId,
          deliveryId: null,
          expediente: first.expediente,
          ruleCode: 'AUD-03',
          severity: 'MEDIUM',
          summary: `Ráfaga de fotocopiado (${windowCopies} copias en <= 10 min) para expediente ${first.expediente} — Revisión humana sugerida.`,
          evidence: {
            windowCopies,
            threshold: copyBurstThreshold,
            windowStart: new Date(first.jobTimestamp).toISOString(),
          },
          dedupeKey: `AUD-03:${input.unitId}:${first.assetId}:${first.expediente}:${formatDateKey(new Date(first.jobTimestamp))}`,
        });
        break;
      }
    }
  }

  // AUD-06: Equipo activo (OPERACION) sin telemetría SNMP > 48h
  for (const printer of input.printers) {
    if ((printer.estado || '').trim().toUpperCase() !== 'OPERACION') continue;
    const lastMs = printer.lastReadAt ? new Date(printer.lastReadAt).getTime() : 0;
    if (!lastMs || input.now.getTime() - lastMs > offlineThresholdMs) {
      const hoursOffline = lastMs
        ? Math.round((input.now.getTime() - lastMs) / 3600000)
        : null;
      pushAlert({
        unitId: input.unitId,
        assetId: printer.assetId,
        deliveryId: null,
        expediente: null,
        ruleCode: 'AUD-06',
        severity: 'OPERATIONAL',
        summary: `Equipo ${printer.name} (asset ${printer.assetId}) sin lectura SNMP exitosa por > 48h${hoursOffline ? ` (${hoursOffline}h)` : ''}.`,
        evidence: {
          assetId: printer.assetId,
          lastReadAt: printer.lastReadAt ? new Date(printer.lastReadAt).toISOString() : null,
          hoursOffline,
        },
        dedupeKey: `AUD-06:${input.unitId}:${printer.assetId}:${dayKey}`,
      });
    }
  }

  // AUD-07: Descuadre de caja de papel (EARLY_REQUEST_MISMATCH / UNTRACKED_SURPLUS)
  for (const delivery of input.deliveries) {
    if (
      delivery.reconciliationStatus !== 'EARLY_REQUEST_MISMATCH' &&
      delivery.reconciliationStatus !== 'UNTRACKED_SURPLUS'
    ) {
      continue;
    }
    const isEarly = delivery.reconciliationStatus === 'EARLY_REQUEST_MISMATCH';
    pushAlert({
      unitId: input.unitId,
      assetId: delivery.assetId,
      deliveryId: delivery.id,
      expediente: null,
      ruleCode: 'AUD-07',
      severity: isEarly ? 'HIGH' : 'MEDIUM',
      summary: isEarly
        ? `Descuadre de caja de papel (solicitud prematura) en entrega #${delivery.id} (justificadas ${delivery.sheetsAccounted}/${delivery.sheetsDelivered} hojas) — Revisión humana sugerida.`
        : `Excedente de consumo sin nueva entrega registrada en entrega #${delivery.id} (${delivery.sheetsAccounted}/${delivery.sheetsDelivered} hojas) — Revisión humana sugerida.`,
      evidence: {
        deliveryId: delivery.id,
        reconciliationStatus: delivery.reconciliationStatus,
        sheetsDelivered: delivery.sheetsDelivered,
        sheetsAccounted: delivery.sheetsAccounted,
      },
      dedupeKey: `AUD-07:${input.unitId}:${delivery.id}:${delivery.reconciliationStatus}`,
    });
  }

  return alerts;
}

export interface UnitAlertBundle {
  unitId: string;
  unitName: string;
  recipients: string[];
  alerts: Array<{
    id?: string;
    ruleCode: AuditRuleCode;
    severity: AuditSeverity;
    summary: string;
    assetId?: string | null;
    expediente?: string | null;
  }>;
}

export interface RecipientConsolidatedReport {
  recipient: string;
  sections: Array<{
    unitId: string;
    unitName: string;
    alerts: UnitAlertBundle['alerts'];
  }>;
}

/**
 * Consolidates biweekly audit reports per technician email so multi-unit technicians
 * (e.g. Jalisco + Colima -> lgutierrez) receive ONE unified email with clear sections per unit,
 * while strictly isolating other Operational Units (CONSTITUTION P7 / ADR-005).
 */
export function groupUnitReportsByRecipient(
  bundles: UnitAlertBundle[],
): RecipientConsolidatedReport[] {
  const byRecipient = new Map<string, RecipientConsolidatedReport>();

  for (const bundle of bundles) {
    if (!bundle.alerts || bundle.alerts.length === 0) continue;
    for (const rawEmail of bundle.recipients) {
      const email = (rawEmail || '').trim().toLowerCase();
      if (!email || !email.includes('@')) continue;

      let entry = byRecipient.get(email);
      if (!entry) {
        entry = { recipient: email, sections: [] };
        byRecipient.set(email, entry);
      }

      if (!entry.sections.some((s) => s.unitId === bundle.unitId)) {
        entry.sections.push({
          unitId: bundle.unitId,
          unitName: bundle.unitName,
          alerts: bundle.alerts,
        });
      }
    }
  }

  return Array.from(byRecipient.values()).map((entry) => ({
    ...entry,
    sections: entry.sections.sort((a, b) => Number(a.unitId) - Number(b.unitId)),
  }));
}
