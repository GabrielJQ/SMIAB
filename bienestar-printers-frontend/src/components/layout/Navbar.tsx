"use client";

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { LayoutDashboard, Printer, Droplet, BarChart3, Package, ShieldCheck, Menu, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useDashboardStore } from '@/store/useDashboardStore';

const NAV_ITEMS = [
    { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
    { name: 'Impresoras', path: '/printers', icon: Printer },
    { name: 'Tóner', path: '/toner', icon: Droplet },
    { name: 'Impresión', path: '/statistics', icon: BarChart3 },
    { name: 'Papel', path: '/paper-control', icon: Package },
    { name: 'Auditoría', path: '/audit', icon: ShieldCheck },
];

export const Navbar = () => {
    const pathname = usePathname();
    const queryClient = useQueryClient();
    const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false);
    const { unitName, authorizedUnits, selectedUnitId, setSelectedUnitId } = useDashboardStore();
    const hasMultipleUnits = authorizedUnits.length > 1;
    const displayUnitName = unitName || authorizedUnits[0]?.name || 'Alimentación para el Bienestar';

    const handleUnitChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedUnitId(event.target.value);
        queryClient.invalidateQueries();
    };

    return (
        <nav className="sticky top-0 z-50 w-full bg-white border-b border-slate-200">
            <div className="h-1 w-full bg-guinda-700" />

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex justify-between h-14">
                    <div className="flex items-center gap-8">
                        <Link
                            href="/dashboard"
                            className="flex items-center gap-2.5 shrink-0"
                        >
                            <span className="text-guinda-800 font-semibold text-lg tracking-tight">
                                SMIAB
                            </span>
                            <span className="hidden sm:inline text-xs text-institucional-gris-oscuro border-l border-slate-200 pl-2.5">
                                Monitoreo de impresoras
                            </span>
                        </Link>

                        <div className="hidden md:flex items-center gap-1">
                            {NAV_ITEMS.map((item) => {
                                const Icon = item.icon;
                                const isActive = pathname.startsWith(item.path);
                                return (
                                    <Link
                                        key={item.path}
                                        href={item.path}
                                        className={cn(
                                            'inline-flex items-center px-3 py-1.5 rounded-lg text-sm font-medium transition-colors',
                                            isActive
                                                ? 'bg-guinda-50 text-guinda-800'
                                                : 'text-slate-600 hover:text-guinda-800 hover:bg-slate-50',
                                        )}
                                    >
                                        <Icon
                                            className={cn(
                                                'w-4 h-4 mr-1.5',
                                                isActive ? 'text-guinda-700' : 'text-slate-400',
                                            )}
                                        />
                                        {item.name}
                                    </Link>
                                );
                            })}
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="hidden md:flex flex-col items-end">
                            <span className="text-[11px] font-medium text-institucional-gris-oscuro">
                                Unidad
                            </span>
                            {hasMultipleUnits ? (
                                <select
                                    aria-label="Unidad operativa"
                                    value={selectedUnitId}
                                    onChange={handleUnitChange}
                                    className="text-sm font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-md px-2 py-0.5 max-w-[240px] focus:outline-none focus:ring-2 focus:ring-guinda-700/30 focus:border-guinda-700"
                                >
                                    <option value="all">
                                        Todas mis unidades ({authorizedUnits.length})
                                    </option>
                                    {authorizedUnits.map((unit) => (
                                        <option key={unit.id} value={unit.id}>
                                            {unit.name}
                                        </option>
                                    ))}
                                </select>
                            ) : (
                                <span className="text-sm font-semibold text-slate-800 max-w-[220px] truncate">
                                    {displayUnitName}
                                </span>
                            )}
                        </div>

                        <button
                            type="button"
                            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                            className="md:hidden inline-flex items-center justify-center p-2 rounded-lg text-slate-600 hover:text-guinda-700 hover:bg-guinda-50"
                            aria-label={isMobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
                        >
                            {isMobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
                        </button>
                    </div>
                </div>
            </div>

            {isMobileMenuOpen && (
                <div className="md:hidden bg-white border-t border-slate-100">
                    <div className="px-3 py-3 space-y-1">
                        {hasMultipleUnits ? (
                            <div className="px-3 pb-2">
                                <label
                                    htmlFor="mobile-unit-select"
                                    className="block text-[11px] font-medium text-institucional-gris-oscuro mb-1"
                                >
                                    Unidad operativa
                                </label>
                                <select
                                    id="mobile-unit-select"
                                    aria-label="Unidad operativa (móvil)"
                                    value={selectedUnitId}
                                    onChange={(e) => {
                                        handleUnitChange(e);
                                        setIsMobileMenuOpen(false);
                                    }}
                                    className="w-full text-sm font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5"
                                >
                                    <option value="all">
                                        Todas mis unidades ({authorizedUnits.length})
                                    </option>
                                    {authorizedUnits.map((unit) => (
                                        <option key={unit.id} value={unit.id}>
                                            {unit.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        ) : (
                            <p className="px-3 pb-2 text-xs text-institucional-gris-oscuro">
                                {displayUnitName}
                            </p>
                        )}
                        {NAV_ITEMS.map((item) => {
                            const Icon = item.icon;
                            const isActive = pathname.startsWith(item.path);
                            return (
                                <Link
                                    key={item.path}
                                    href={item.path}
                                    onClick={() => setIsMobileMenuOpen(false)}
                                    className={cn(
                                        'flex items-center px-3 py-3 rounded-lg text-sm font-medium',
                                        isActive
                                            ? 'bg-guinda-700 text-white'
                                            : 'text-slate-700 hover:bg-slate-50',
                                    )}
                                >
                                    <Icon className="w-4 h-4 mr-3 opacity-80" />
                                    {item.name}
                                </Link>
                            );
                        })}
                    </div>
                </div>
            )}
        </nav>
    );
};
