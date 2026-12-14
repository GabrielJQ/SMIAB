"use client";

import React, { useState } from 'react';
import { useDashboardStore } from '@/store/useDashboardStore';
import { usePrinterMonthlyStats } from '@/hooks/usePrinterMonthlyStats';
import { Activity, ChevronDown } from 'lucide-react';
import { DashboardCard } from '@/components/ui/DashboardCard';
import { BaseBarChart } from '@/components/ui/charts/BaseBarChart';
import { BRAND, CHART_COLORS, MONTH_NAMES } from '@/lib/constants';
import { Bar } from 'recharts';

export const PrinterHistoryWidget = () => {
    const { selectedPrinterId, selectedPrinter } = useDashboardStore();
    const now = new Date();
    const [selectedYear, setSelectedYear] = useState(now.getFullYear());

    const { data: history = [], isLoading } = usePrinterMonthlyStats(selectedPrinterId, selectedYear);

    const currentYear = new Date().getFullYear();
    const years = Array.from({ length: currentYear - 2024 + 1 }, (_, i) => 2024 + i);

    if (!selectedPrinterId) {
        return (
            <DashboardCard className="flex flex-col items-center justify-center text-slate-400">
                <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-4">
                    <Activity className="w-10 h-10 opacity-30" />
                </div>
                <p className="text-lg font-semibold text-slate-500">Producción por impresora</p>
                <p className="text-xs text-slate-400 mt-1">Selecciona un equipo de impresión</p>
            </DashboardCard>
        );
    }

    if (isLoading) {
        return (
            <DashboardCard className="flex items-center justify-center">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-10 h-10 border-4 border-slate-100 border-t-guinda-700 rounded-full animate-spin" />
                    <p className="text-sm text-slate-500">Cargando historial…</p>
                </div>
            </DashboardCard>
        );
    }

    const chartData = history.map((item, index) => ({
        name: MONTH_NAMES[item.month - 1],
        fullName: `${MONTH_NAMES[item.month - 1]} ${item.year}`,
        value: item.totalImpressions,
        impresiones: item.printOnly,
        copias: item.copies,
        color: CHART_COLORS[index % CHART_COLORS.length],
    }));

    const totalProduction = history.reduce((acc, curr) => acc + curr.totalImpressions, 0);

    return (
        <DashboardCard className="min-h-[400px] h-full flex flex-col">
            <div className="flex flex-col md:flex-row md:items-start justify-between mb-4 gap-4">
                <div>
                    <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-1">
                        <Activity className="w-4 h-4 text-guinda-700" />
                        Documentos impresos (páginas)
                    </h3>
                    <div className="flex items-baseline gap-2 mb-2">
                        <span className="text-3xl font-semibold text-slate-900 tabular-nums">
                            {totalProduction.toLocaleString()}
                        </span>
                        <div className="flex flex-col">
                            <span className="text-sm text-slate-600">páginas</span>
                            <span className="text-xs text-slate-400">Acumulado {selectedYear}</span>
                        </div>
                    </div>
                    <p className="text-xs text-slate-500">
                        Impresora: <span className="text-slate-700 font-medium">{selectedPrinter?.name}</span>
                    </p>
                </div>

                <div className="relative">
                    <select
                        value={selectedYear}
                        onChange={(e) => setSelectedYear(Number(e.target.value))}
                        className="appearance-none cursor-pointer bg-white border border-slate-200 py-2 px-4 pr-9 rounded-lg text-sm text-slate-700"
                    >
                        {years.map((y) => (
                            <option key={y} value={y}>
                                {y}
                            </option>
                        ))}
                    </select>
                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                </div>
            </div>

            <div className="w-full mt-2 flex-1 min-h-[280px]">
                {!history || history.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-slate-400">
                        <Activity className="w-10 h-10 mb-2 opacity-40" />
                        <p className="text-sm">Sin datos disponibles</p>
                    </div>
                ) : (
                    <BaseBarChart
                        data={chartData}
                        dataKey={undefined as any}
                        barSize={40}
                        tooltipContent={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const data = payload[0].payload;
                            return (
                                <div className="bg-white p-3 rounded-lg shadow-md border border-slate-200 text-sm">
                                    <p className="text-xs text-slate-500 mb-2">{data.fullName || data.name}</p>
                                    <p className="font-semibold text-slate-800 mb-2">
                                        {data.value.toLocaleString()} páginas
                                    </p>
                                    <div className="flex gap-4 border-t border-slate-100 pt-2">
                                        <div className="flex items-center gap-1.5">
                                            <div
                                                className="w-2 h-2 rounded-full"
                                                style={{ backgroundColor: BRAND.guinda }}
                                            />
                                            <span className="text-xs text-slate-600">
                                                Imp: {data.impresiones.toLocaleString()}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <div
                                                className="w-2 h-2 rounded-full"
                                                style={{ backgroundColor: BRAND.sand }}
                                            />
                                            <span className="text-xs text-slate-600">
                                                Cop: {data.copias.toLocaleString()}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            );
                        }}
                    >
                        <Bar dataKey="impresiones" stackId="a" fill={BRAND.guinda} />
                        <Bar dataKey="copias" stackId="a" fill={BRAND.sand} radius={[4, 4, 0, 0]} />
                    </BaseBarChart>
                )}
            </div>
        </DashboardCard>
    );
};
