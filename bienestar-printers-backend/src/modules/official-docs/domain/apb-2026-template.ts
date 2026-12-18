import { reconcileBoxDelivery, type ReconciliationStatus } from '../../paper-control/domain/reconciliation.engine';

export interface Apb2026DocumentData {
  unitName: string;
  departmentName: string;
  dateLabel: string;
  responsibleName: string;
  responsibleEmail: string;
  responsibleExpediente: string;
  assetId: string;
  marca: string;
  modelo: string;
  serie: string;
  ipAddress: string;
  accessorySerial?: string | null;
  accessoryPartida?: number | null;
  boxesDelivered: number;
  sheetsDelivered: number;
  counterAtDelivery: number;
  currentCounter: number;
  wasteSheetsReported: number;
  reconciliationStatus?: ReconciliationStatus;
  documentHash?: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STATUS_LABELS: Record<ReconciliationStatus, string> = {
  OK: 'CUADRA (CONSUMO NORMAL)',
  REORDER_SOON: 'REABASTO PREVENTIVO (<= 20% REMANENTE)',
  EARLY_REQUEST_MISMATCH: 'NO CUADRA — SOLICITUD PREMATURA (AUD-07)',
  UNTRACKED_SURPLUS: 'NO CUADRA — EXCEDENTE NO REGISTRADO (AUD-07)',
};

/**
 * Generates the 2-page official HTML document for APB 2026 ("Registro de Distribución de Papel")
 * + Page 2 "ESTADÍSTICA DEL EQUIPO" annex per Oficio ALIMENTACIÓN/UAF/GS/SIT/553/2026 and ADR-006.
 */
export function buildApb2026DocumentHtml(data: Apb2026DocumentData): string {
  const packagesDelivered = Math.max(1, Math.round((data.sheetsDelivered || 5000) / 500));
  const reconciliation = reconcileBoxDelivery({
    sheetsDelivered: data.sheetsDelivered,
    counterAtDelivery: data.counterAtDelivery,
    currentCounter: data.currentCounter,
    wasteSheetsReported: data.wasteSheetsReported,
  });
  const finalStatus = data.reconciliationStatus || reconciliation.status;
  const statusLabel = STATUS_LABELS[finalStatus] || finalStatus;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Registro de Distribución de Papel APB 2026 — Asset ${escapeHtml(data.assetId)}</title>
  <style>
    * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
    body { margin: 0; padding: 24px; color: #1e293b; font-size: 12px; }
    .header { border-bottom: 3px solid #691c32; padding-bottom: 10px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-end; }
    .header h1 { margin: 0; font-size: 16px; color: #691c32; }
    .header p { margin: 2px 0 0; font-size: 11px; color: #475569; }
    .meta-badge { text-align: right; font-size: 10px; color: #475569; }
    .section { margin-bottom: 14px; border: 1px solid #cbd5e1; border-radius: 4px; overflow: hidden; }
    .section-title { background: #691c32; color: #fff; font-weight: bold; padding: 6px 10px; font-size: 11px; letter-spacing: 0.4px; }
    table { width: 100%; border-collapse: collapse; }
    td, th { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
    th { background: #f8fafc; font-weight: bold; width: 24%; color: #334155; }
    .signatures { display: flex; justify-content: space-between; gap: 24px; margin-top: 36px; }
    .sig-box { flex: 1; text-align: center; border-top: 1px solid #334155; padding-top: 6px; font-size: 11px; }
    .page-break { page-break-before: always; }
    .status-pill { display: inline-block; padding: 4px 10px; border-radius: 4px; font-weight: bold; background: #f1f5f9; border: 1px solid #94a3b8; }
    .footer-hash { margin-top: 24px; font-size: 10px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 8px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>ALIMENTACIÓN PARA EL BIENESTAR</h1>
      <p><strong>REGISTRO DE DISTRIBUCIÓN DE PAPEL</strong> — APB ACTUALIZACIÓN 2026</p>
      <p>INDUSTRIAS SANDOVAL (SERVICIO ADMINISTRADO — PSG/053/2025)</p>
    </div>
    <div class="meta-badge">
      <div>Oficio ALIMENTACIÓN/UAF/GS/SIT/553/2026</div>
      <div>${escapeHtml(data.unitName)} — ${escapeHtml(data.dateLabel)}</div>
    </div>
  </div>

  <div class="section">
    <div class="section-title">1. UBICACIÓN Y UNIDAD OPERATIVA</div>
    <table>
      <tr>
        <th>Unidad Operativa</th>
        <td>${escapeHtml(data.unitName)}</td>
        <th>Área / Almacén</th>
        <td>${escapeHtml(data.departmentName)}</td>
      </tr>
      <tr>
        <th>Lugar y Fecha</th>
        <td>${escapeHtml(data.unitName)}, ${escapeHtml(data.dateLabel)}</td>
        <th>Contrato / Proveedor</th>
        <td>PSG/053/2025 — INDUSTRIAS SANDOVAL</td>
      </tr>
    </table>
  </div>

  <div class="section">
    <div class="section-title">2. DATOS DEL RECEPTOR / RESGUARDANTE VIGENTE</div>
    <table>
      <tr>
        <th>Nombre Completo</th>
        <td>${escapeHtml(data.responsibleName || 'N/D')}</td>
        <th>No. de Empleado (Expediente)</th>
        <td>${escapeHtml(data.responsibleExpediente || 'N/D')}</td>
      </tr>
      <tr>
        <th>Correo Institucional</th>
        <td colspan="3">${escapeHtml(data.responsibleEmail || 'N/D')}</td>
      </tr>
    </table>
  </div>

  <div class="section">
    <div class="section-title">3. IDENTIFICACIÓN DEL EQUIPO MULTIFUNCIONAL</div>
    <table>
      <tr>
        <th>Marca / Modelo</th>
        <td>${escapeHtml(data.marca)} ${escapeHtml(data.modelo)}</td>
        <th>No. de Serie</th>
        <td>${escapeHtml(data.serie)}</td>
      </tr>
      <tr>
        <th>ID Activo (SAI)</th>
        <td>${escapeHtml(data.assetId)}</td>
        <th>Dirección IP</th>
        <td>${escapeHtml(data.ipAddress)}</td>
      </tr>
      <tr>
        <th>Bandeja Adicional PF-1100</th>
        <td>${escapeHtml(data.accessorySerial || 'N/A')}</td>
        <th>Partida</th>
        <td>${escapeHtml(data.accessoryPartida ?? 'N/A')}</td>
      </tr>
    </table>
  </div>

  <div class="section">
    <div class="section-title">4. DETALLE DE DISTRIBUCIÓN DE PAPEL BOND</div>
    <table>
      <tr>
        <th>Cajas Entregadas</th>
        <td>${escapeHtml(data.boxesDelivered)} caja(s)</td>
        <th>Paquetes (500 hojas)</th>
        <td>${escapeHtml(packagesDelivered)} paquete(s)</td>
      </tr>
      <tr>
        <th>Total de Hojas</th>
        <td>${escapeHtml(data.sheetsDelivered.toLocaleString('es-MX'))} hojas</td>
        <th>Contador SNMP en Entrega</th>
        <td>${escapeHtml(data.counterAtDelivery.toLocaleString('es-MX'))} págs.</td>
      </tr>
      <tr>
        <th>Merma Declarada</th>
        <td colspan="3">${escapeHtml(data.wasteSheetsReported.toLocaleString('es-MX'))} hojas</td>
      </tr>
    </table>
  </div>

  <div class="signatures">
    <div class="sig-box">
      <strong>ENTREGA</strong><br />
      Enlace Informático — ${escapeHtml(data.unitName)}
    </div>
    <div class="sig-box">
      <strong>RECIBE DE CONFORMIDAD</strong><br />
      ${escapeHtml(data.responsibleName || 'Responsable de Equipo / Almacén')}<br />
      Exp. ${escapeHtml(data.responsibleExpediente || 'N/D')}
    </div>
  </div>

  <div class="page-break" style="page-break-before: always;"></div>

  <div class="header">
    <div>
      <h1>ANEXO — ESTADÍSTICA DEL EQUIPO</h1>
      <p>ADJUNTAR ESTADÍSTICA DEL EQUIPO — Conciliación Física vs. Telemetría SNMP</p>
    </div>
    <div class="meta-badge">
      <div>Asset ID: ${escapeHtml(data.assetId)} | IP: ${escapeHtml(data.ipAddress)}</div>
      <div>${escapeHtml(data.unitName)} — ${escapeHtml(data.dateLabel)}</div>
    </div>
  </div>

  <div class="section">
    <div class="section-title">CONCILIACIÓN DE CAJA DE PAPEL</div>
    <table>
      <tr>
        <th>Contador Inicial (Entrega)</th>
        <td>${escapeHtml(data.counterAtDelivery.toLocaleString('es-MX'))} págs.</td>
        <th>Contador Actual (SNMP)</th>
        <td>${escapeHtml(data.currentCounter.toLocaleString('es-MX'))} págs.</td>
      </tr>
      <tr>
        <th>Hojas Consumidas (SNMP)</th>
        <td>${escapeHtml(reconciliation.sheetsConsumed.toLocaleString('es-MX'))}</td>
        <th>Merma Declarada</th>
        <td>${escapeHtml(reconciliation.wasteSheetsReported.toLocaleString('es-MX'))}</td>
      </tr>
      <tr>
        <th>Total Justificado</th>
        <td>${escapeHtml(reconciliation.sheetsAccounted.toLocaleString('es-MX'))} / ${escapeHtml(data.sheetsDelivered.toLocaleString('es-MX'))}</td>
        <th>Remanente Estimado</th>
        <td>${escapeHtml(reconciliation.estimatedRemaining.toLocaleString('es-MX'))} hojas</td>
      </tr>
      <tr>
        <th>Estado de Conciliación</th>
        <td colspan="3"><span class="status-pill">${escapeHtml(statusLabel)}</span></td>
      </tr>
    </table>
  </div>

  <div class="footer-hash">
    Generado automáticamente por SMIAB Nacional sobre fuente única SAI.
    ${data.documentHash ? ` | Integridad SHA-256: <code>${escapeHtml(data.documentHash)}</code>` : ''}
  </div>
</body>
</html>`;
}
