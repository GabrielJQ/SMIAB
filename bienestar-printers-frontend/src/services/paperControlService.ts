import { api } from './api';

export type ReconciliationStatus =
  | 'OK'
  | 'REORDER_SOON'
  | 'EARLY_REQUEST_MISMATCH'
  | 'UNTRACKED_SURPLUS';

export interface PaperReconciliation {
  sheetsDelivered: number;
  sheetsConsumed: number;
  wasteSheetsReported: number;
  sheetsAccounted: number;
  estimatedRemaining: number;
  unjustifiedGap: number;
  accountedRatio: number;
  counterResetDetected: boolean;
  status: ReconciliationStatus;
}

export interface PaperOverviewItem {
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
    deliveredAt: string;
    reconciliation: PaperReconciliation;
  } | null;
}

export interface PaperOverviewResponse {
  summary: {
    totalActivePrinters: number;
    counts: {
      OK: number;
      REORDER_SOON: number;
      EARLY_REQUEST_MISMATCH: number;
      UNTRACKED_SURPLUS: number;
      NO_OPEN_BOX: number;
    };
    stock: {
      totalBatches: number;
      boxesReceivedTotal: number;
      boxesRemainingTotal: number;
    };
  };
  items: PaperOverviewItem[];
}

export interface SitMonthlyConsolidation {
  unitId: string;
  unitName: string;
  periodKey: string;
  activePrintersCount: number;
  boxesDelivered: number;
  sheetsDelivered: number;
  sheetsConsumed: number;
  wasteSheetsReported: number;
  seasonalFactor: number;
  recommendedBoxesNextMonth: number;
}

export async function getPaperOverview(): Promise<PaperOverviewResponse> {
  const { data } = await api.get('/paper-control/overview');
  return data;
}

export async function getSitMonthlyConsolidation(
  year: number,
  month: number,
): Promise<SitMonthlyConsolidation[]> {
  const { data } = await api.get('/official-docs/sit-monthly', {
    params: { year, month },
  });
  return data;
}

export async function createPaperBatch(payload: {
  boxesReceived: number;
  receiptReference?: string;
  notes?: string;
}) {
  const { data } = await api.post('/paper-control/batches', payload);
  return data;
}

export async function createPaperDelivery(payload: {
  assetId: string;
  boxesDelivered?: number;
  wasteOnPreviousBox?: number;
  notes?: string;
}) {
  const { data } = await api.post('/paper-control/deliveries', payload);
  return data;
}

export async function updateDeliveryWaste(
  deliveryId: string,
  wasteSheetsReported: number,
) {
  const { data } = await api.patch(`/paper-control/deliveries/${deliveryId}/waste`, {
    wasteSheetsReported,
  });
  return data;
}

export async function reconcileOpenDeliveries() {
  const { data } = await api.post('/paper-control/reconcile');
  return data;
}

export async function dispatchDeliveryPdf(deliveryId: string) {
  const { data } = await api.post(`/official-docs/deliveries/${deliveryId}/dispatch`);
  return data;
}

export async function downloadDeliveryPdf(deliveryId: string) {
  const response = await api.get(`/official-docs/deliveries/${deliveryId}/pdf`, {
    responseType: 'blob',
  });
  const blobUrl = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = blobUrl;
  link.setAttribute('download', `Registro_Papel_APB2026_${deliveryId}.pdf`);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(blobUrl);
}

export async function dispatchSitMonthly(year: number, month: number) {
  const { data } = await api.post('/official-docs/sit-monthly/dispatch', null, {
    params: { year, month },
  });
  return data;
}
