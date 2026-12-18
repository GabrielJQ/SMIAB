import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuditDashboard } from '@/components/audit/AuditDashboard';
import * as auditService from '@/services/auditService';

vi.mock('@/services/auditService', () => ({
  getAuditAlerts: vi.fn(),
  getUserCounters: vi.fn(),
  runAuditEvaluation: vi.fn(),
  dispatchBiweeklyAudit: vi.fn(),
  reviewAuditAlert: vi.fn(),
}));

describe('AuditDashboard — P4-T2', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (auditService.getAuditAlerts as any).mockResolvedValue([
      {
        id: '101',
        unitId: '4',
        assetId: '812',
        expediente: '1004',
        ruleCode: 'AUD-07',
        severity: 'HIGH',
        status: 'OPEN',
        summary: 'Descuadre de caja de papel en entrega #50 — Revisión humana sugerida.',
        createdAt: '2026-12-18T12:00:00Z',
      },
    ]);
    (auditService.getUserCounters as any).mockResolvedValue([
      {
        id: '1',
        assetId: '812',
        unitId: '4',
        expediente: '1029',
        accountName: 'Víctor Manuel Mejía',
        isVisitor: false,
        totalPages: '850',
        printPages: '700',
        copyPages: '150',
        quotaPages: 1000,
        isActive: true,
      },
    ]);
    (auditService.reviewAuditAlert as any).mockResolvedValue({ id: '101', status: 'REVIEWED' });
  });

  it('renders preventive governance notice, human review action, and Job Accounting counters tab', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AuditDashboard />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Descuadre de caja de papel en entrega #50/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/sin sanciones automáticas/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /marcar revisada/i }));
    await waitFor(() => {
      expect(auditService.reviewAuditAlert).toHaveBeenCalledWith('101', 'REVIEWED', expect.any(String));
    });

    fireEvent.click(screen.getByRole('button', { name: /consumo por expediente/i }));
    await waitFor(() => {
      expect(screen.getByText('Víctor Manuel Mejía')).toBeInTheDocument();
    });
  });
});
