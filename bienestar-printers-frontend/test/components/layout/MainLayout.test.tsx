import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MainLayout } from '@/components/layout/MainLayout';
import { api } from '@/services/api';
import { useDashboardStore } from '@/store/useDashboardStore';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
}));

vi.mock('@/services/api', async () => {
  const actual = await vi.importActual<typeof import('@/services/api')>('@/services/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      get: vi.fn(),
    },
  };
});

describe('MainLayout — P1-T6 authorized units hydration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    useDashboardStore.setState({
      currentUnit: null,
      unitName: null,
      authorizedUnits: [],
      selectedUnitId: 'all',
      selectedPrinterId: null,
      selectedPrinter: null,
      isMobileMenuOpen: false,
    });
  });

  it('hydrates authorizedUnits from /auth/me and resets unauthorized stored unitId to all', async () => {
    sessionStorage.setItem('smiab_selected_unit_id', '1'); // Oaxaca (unauthorized for Jalisco+Colima)
    (api.get as any).mockResolvedValue({
      data: {
        internal: { unit_name: 'Jalisco' },
        authorizedUnits: [
          { id: '4', name: 'Jalisco' },
          { id: '6', name: 'Colima' },
        ],
      },
    });

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MainLayout>
          <div>content</div>
        </MainLayout>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(useDashboardStore.getState().authorizedUnits).toHaveLength(2);
    });

    expect(useDashboardStore.getState().unitName).toBe('Jalisco');
    expect(useDashboardStore.getState().selectedUnitId).toBe('all');
    expect(sessionStorage.getItem('smiab_selected_unit_id')).toBeNull();
  });
});
