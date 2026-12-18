import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PaperControlDashboard } from '@/components/paper-control/PaperControlDashboard';
import * as paperService from '@/services/paperControlService';

vi.mock('@/services/paperControlService', () => ({
  getPaperOverview: vi.fn(),
  getSitMonthlyConsolidation: vi.fn(),
  createPaperBatch: vi.fn(),
  createPaperDelivery: vi.fn(),
  updateDeliveryWaste: vi.fn(),
  reconcileOpenDeliveries: vi.fn(),
  dispatchDeliveryPdf: vi.fn(),
  dispatchSitMonthly: vi.fn(),
}));

describe('PaperControlDashboard — P4-T2', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (paperService.getPaperOverview as any).mockResolvedValue({
      summary: {
        totalActivePrinters: 1,
        counts: { OK: 0, REORDER_SOON: 1, EARLY_REQUEST_MISMATCH: 0, UNTRACKED_SURPLUS: 0, NO_OPEN_BOX: 0 },
        stock: { totalBatches: 1, boxesReceivedTotal: 20, boxesRemainingTotal: 19 },
      },
      items: [
        {
          assetId: '812',
          unitId: '4',
          unitName: 'Jalisco',
          departmentName: 'GERENCIA DE SUCURSAL',
          ipAddress: '10.101.14.14',
          printerName: 'Kyocera Gerencia',
          marca: 'Kyocera',
          modelo: 'ECOSYS MA4000wifx',
          serie: '1LT5Y04066',
          totalPagesPrinted: 14200,
          accessory: { accessoryType: 'PF-1100', serialNumber: 'VFD57H3412', partida: 1 },
          responsible: { employeeId: '1029', name: 'Víctor Manuel Mejía', expediente: '1029', email: 'vmejia@alimentacionbienestar.gob.mx' },
          openDelivery: {
            id: '50',
            boxesDelivered: 1,
            sheetsDelivered: 5000,
            counterAtDelivery: 10000,
            wasteSheetsReported: 100,
            deliveredAt: '2026-12-01T12:00:00Z',
            reconciliation: {
              sheetsDelivered: 5000,
              sheetsConsumed: 4200,
              wasteSheetsReported: 100,
              sheetsAccounted: 4300,
              estimatedRemaining: 700,
              unjustifiedGap: 700,
              accountedRatio: 0.86,
              counterResetDetected: false,
              status: 'REORDER_SOON',
            },
          },
        },
      ],
    });
    (paperService.getSitMonthlyConsolidation as any).mockResolvedValue([
      {
        unitId: '4',
        unitName: 'Jalisco',
        periodKey: '2026-12',
        activePrintersCount: 15,
        boxesDelivered: 10,
        sheetsDelivered: 50000,
        sheetsConsumed: 46000,
        wasteSheetsReported: 500,
        seasonalFactor: 1.25,
        recommendedBoxesNextMonth: 13,
      },
    ]);
  });

  it('renders traffic-light reconciliation, PF-1100 tray badge, and SIT monthly tab', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <PaperControlDashboard />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Kyocera Gerencia')).toBeInTheDocument();
    });

    expect(screen.getByText(/VFD57H3412/)).toBeInTheDocument();
    expect(screen.getAllByText(/Reabasto pronto/i).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('button', { name: /consolidado sit/i }));
    await waitFor(() => {
      expect(screen.getByText(/13 caja/i)).toBeInTheDocument();
    });
  });
});
