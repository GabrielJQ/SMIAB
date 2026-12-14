"use client";

import React, { useState } from 'react';
import { useDashboardStore } from '@/store/useDashboardStore';
import { useQuery } from '@tanstack/react-query';
import { tonerService } from '@/services/tonerService';
import { Printer, Package, ChevronDown } from 'lucide-react';
import { DashboardCard } from '@/components/ui/DashboardCard';
import { BaseBarChart } from '@/components/ui/charts/BaseBarChart';
import { BRAND, MONTH_NAMES } from '@/lib/constants';

export const TonerPrinterStatsWidget = () => {
    const { selectedPrinterId, selectedPrinter } = useDashboardStore();
    const now = new Date();
    const [selectedYear, setSelectedYear] = useState(now.getFullYear());

    const { data: history, isLoading } = useQuery({
        queryKey: ['toner-printer-history', selectedPrinterId, selectedYear],
        queryFn: () => tonerService.getPrinterHistory(selectedPrinterId!, selectedYear, 12),
        enabled: !!selectedPrinterId,
    });

    const chartData = React.useMemo(() => {
        return Array.from({ length: 12 }, (_, index) => {
            const iterMonth = index + 1;
            const dbRecord = history?.find((d) => d.month === iterMonth);
            const value = dbRecord ? dbRecord.toner_count : 0;
            return {
                name: MONTH_NAMES[index],
                fullName: `${MONTH_NAMES[index]} ${selectedYear}`,
                value,
                color: BRAND.green,
            };
        });
    }, [history, selectedYear]);

    const totalConsumed = React.useMemo(
        () => chartData.reduce((acc, curr) => acc + curr.value, 0),
        [chartData],
    );

    const currentYear = new Date().getFullYear();
    const years = Array.from({ length: currentYear - 2024 + 1 }, (_, i) => 2024 + i);

    if (!selectedPrinterId) {
        return (
            <DashboardCard className="flex flex-col items-center justify-center text-slate-400 min-h-[400px]">
                <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-4">
                    <Printer className="w-10 h-10 opacity-30" />
                </div>
                <p className="text-lg font-semibold text-slate-500">Cambios por equipo</p>
                <p className="text-xs text-slate-400 mt-1">Selecciona una impresora en la lista</p>
            </DashboardCard>
        );
    }

    if (isLoading) {
        return (
            <DashboardCard className="flex items-center justify-center min-h-[400px]">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-10 h-10 border-4 border-slate-100 border-t-guinda-700 rounded-full animate-spin" />
                    <p className="text-sm text-slate-500">Consultando historial…</p>
                </div>
            </DashboardCard>
        );
    }

    return (
        <DashboardCard className="min-h-[400px] flex flex-col">
            <div className="flex flex-col md:flex-row md:items-start justify-between mb-4 gap-4">
                <div>
                    <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-1">
                        <Package className="w-4 h-4 text-guinda-700" />
                        Cartuchos detectados como cambiados
                    </h3>
                    <div className="flex items-baseline gap-2 mb-2">
                        <span className="text-3xl font-semibold text-slate-900 tabular-nums">
                            {totalConsumed.toLocaleString()}
                        </span>
                        <div className="flex flex-col">
                            <span className="text-sm text-slate-600">cambios</span>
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

            <div className="flex-1 w-full min-h-[280px] mt-2">
                {chartData.some((d) => d.value > 0) ? (
                    <BaseBarChart
                        data={chartData}
                        dataKey="value"
                        barSize={40}
                        tooltipContent={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const data = payload[0].payload;
                            return (
                                <div className="bg-white p-3 rounded-lg shadow-md border border-slate-200 text-sm">
                                    <p className="text-xs text-slate-500 mb-1">{data.fullName}</p>
                                    <p className="font-semibold text-guinda-800">
                                        {data.value} cambios
                                    </p>
                                </div>
                            );
                        }}
                    />
                ) : (
                    <div className="h-full flex flex-col items-center justify-center text-slate-400">
                        <Package className="w-8 h-8 mb-2 opacity-40" />
                        <p className="text-sm">Sin reemplazos registrados en {selectedYear}</p>
                    </div>
                )}
            </div>
        </DashboardCard>
    );
};
