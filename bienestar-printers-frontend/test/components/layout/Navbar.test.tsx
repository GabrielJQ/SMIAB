import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Navbar } from '@/components/layout/Navbar';
import { useDashboardStore } from '@/store/useDashboardStore';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
}));

const renderWithQueryClient = (ui: React.ReactElement) => {
  const queryClient = new QueryClient();
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
  const utils = render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
  return { ...utils, queryClient, invalidateSpy };
};

describe('Navbar — P1-T6 multi-unit selector', () => {
  beforeEach(() => {
    sessionStorage.clear();
    useDashboardStore.setState({
      currentUnit: null,
      unitName: 'Valles Centrales',
      selectedPrinterId: null,
      selectedPrinter: null,
      isMobileMenuOpen: false,
      authorizedUnits: [{ id: '1', name: 'Valles Centrales' }],
      selectedUnitId: 'all',
    } as any);
  });

  it('does NOT render a unit selector for single-unit users (Oaxaca backward compatibility)', () => {
    renderWithQueryClient(<Navbar />);

    expect(screen.getByText('Valles Centrales')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /unidad operativa/i })).not.toBeInTheDocument();
  });

  it('renders unit selector for multi-unit users (Jalisco + Colima) and updates selection + invalidates queries', () => {
    useDashboardStore.setState({
      unitName: 'Jalisco',
      authorizedUnits: [
        { id: '4', name: 'Jalisco' },
        { id: '6', name: 'Colima' },
      ],
      selectedUnitId: 'all',
    } as any);

    const { invalidateSpy } = renderWithQueryClient(<Navbar />);

    const select = screen.getByRole('combobox', { name: /unidad operativa/i }) as HTMLSelectElement;
    expect(select).toBeInTheDocument();
    expect(select.value).toBe('all');
    expect(screen.getByRole('option', { name: /todas mis unidades/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Jalisco' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Colima' })).toBeInTheDocument();

    fireEvent.change(select, { target: { value: '6' } });

    expect((useDashboardStore.getState() as any).selectedUnitId).toBe('6');
    expect(sessionStorage.getItem('smiab_selected_unit_id')).toBe('6');
    expect(invalidateSpy).toHaveBeenCalled();
  });
});
