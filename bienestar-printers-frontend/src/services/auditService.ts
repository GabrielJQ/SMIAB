import { api } from './api';

export interface AuditAlertItem {
  id: string;
  unitId: string;
  assetId: string | null;
  deliveryId: string | null;
  expediente: string | null;
  ruleCode: string;
  severity: 'HIGH' | 'MEDIUM' | 'INFO' | 'OPERATIONAL';
  status: 'OPEN' | 'REVIEWED' | 'DISMISSED';
  summary: string;
  evidence?: Record<string, unknown>;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  resolutionNotes?: string | null;
  createdAt: string;
}

export interface UserCounterItem {
  id: string;
  assetId: string;
  unitId: string;
  expediente: string;
  accountName: string | null;
  isVisitor: boolean;
  totalPages: string;
  printPages: string;
  copyPages: string;
  quotaPages: number | null;
  isActive: boolean;
  lastSyncedAt?: string;
}

export async function getAuditAlerts(status?: string): Promise<AuditAlertItem[]> {
  const { data } = await api.get('/audit/alerts', {
    params: status && status !== 'ALL' ? { status } : undefined,
  });
  return data;
}

export async function getUserCounters(): Promise<UserCounterItem[]> {
  const { data } = await api.get('/kyocera-accounting/counters');
  return data;
}

export async function runAuditEvaluation() {
  const { data } = await api.post('/audit/run');
  return data;
}

export async function dispatchBiweeklyAudit() {
  const { data } = await api.post('/audit/dispatch-biweekly');
  return data;
}

export async function reviewAuditAlert(
  alertId: string,
  status: 'REVIEWED' | 'DISMISSED',
  resolutionNotes: string,
) {
  const { data } = await api.post(`/audit/alerts/${alertId}/review`, {
    status,
    resolutionNotes,
  });
  return data;
}
