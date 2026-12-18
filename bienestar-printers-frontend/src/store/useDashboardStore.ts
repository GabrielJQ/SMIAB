import { create } from 'zustand';
import { PrinterSummary } from '@/types/printer';
import { SELECTED_UNIT_STORAGE_KEY } from '@/services/api';

export interface AuthorizedUnit {
    id: string;
    name: string;
}

interface DashboardState {
    currentUnit: string | null;
    unitName: string | null;
    authorizedUnits: AuthorizedUnit[];
    selectedUnitId: string;
    selectedPrinterId: string | null;
    selectedPrinter: PrinterSummary | null;
    isMobileMenuOpen: boolean;

    setCurrentUnit: (unitId: string | null) => void;
    setUnitName: (name: string | null) => void;
    setAuthorizedUnits: (units: AuthorizedUnit[]) => void;
    setSelectedUnitId: (unitId: string) => void;
    setSelectedPrinter: (printer: PrinterSummary | null) => void;
    setMobileMenuOpen: (isOpen: boolean) => void;
    toggleMobileMenu: () => void;
}

export const useDashboardStore = create<DashboardState>((set) => ({
    currentUnit: null,
    unitName: null,
    authorizedUnits: [],
    selectedUnitId: 'all',
    selectedPrinterId: null,
    selectedPrinter: null,
    isMobileMenuOpen: false,

    setCurrentUnit: (unitId) => set({ currentUnit: unitId }),
    setUnitName: (name) => set({ unitName: name }),
    setAuthorizedUnits: (units) => set({ authorizedUnits: units }),
    setSelectedUnitId: (unitId) => {
        const normalized = unitId?.trim() || 'all';
        if (typeof window !== 'undefined') {
            if (normalized === 'all') {
                sessionStorage.removeItem(SELECTED_UNIT_STORAGE_KEY);
            } else {
                sessionStorage.setItem(SELECTED_UNIT_STORAGE_KEY, normalized);
            }
        }
        set({
            selectedUnitId: normalized,
            currentUnit: normalized === 'all' ? null : normalized,
            selectedPrinter: null,
            selectedPrinterId: null,
        });
    },
    setSelectedPrinter: (printer) => set({
        selectedPrinter: printer,
        selectedPrinterId: printer?.id ?? null
    }),
    setMobileMenuOpen: (isOpen) => set({ isMobileMenuOpen: isOpen }),
    toggleMobileMenu: () => set((state) => ({ isMobileMenuOpen: !state.isMobileMenuOpen })),
}));
