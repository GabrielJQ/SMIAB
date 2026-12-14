"use client";

import React, { useState } from 'react';
import { useUnitTonerStats } from '@/hooks/useUnitTonerStats';
import { useUnitTopConsumers } from '@/hooks/useUnitTopConsumers';
import { TonerPrinterStatsWidget } from '@/components/toner/TonerPrinterStatsWidget';
import {
    Droplet,
    TrendingUp,
    Calendar,
    ChevronDown,
    ChevronUp,
    PackageOpen,
    Package,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { DashboardCard } from '@/components/ui/DashboardCard';
import { MonthYearFilter } from '@/components/dashboard/MonthYearFilter';
import { BRAND, MONTH_NAMES } from '@/lib/constants';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
} from 'recharts';

export const TonerManagementReport = () => {
    const now = new Date();
    const [selectedYear, setSelectedYear] = useState(now.getFullYear());
    const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
    const [expandedRow, setExpandedRow] = useState<string | null>(null);

    const { data: history, isLoading: isHistoryLoading } = useUnitTonerStats(selectedYear, selectedMonth);
    const { data: topConsumers, isLoading: isConsumersLoading } = useUnitTopConsumers(selectedYear, selectedMonth);

    const chartData = React.useMemo(() => {
        if (!history) return [];
        return Array.from({ length: 12 }, (_, index) => {
            const iterMonth = index + 1;
            const dbRecord = history.find((d) => d.month === iterMonth && d.year === selectedYear);
            const value = dbRecord ? dbRecord.changes : 0;
            return {
                name: MONTH_NAMES[index],
                fullName: `${MONTH_NAMES[index]} ${selectedYear}`,
                value,
            };
        });
    }, [history, selectedYear]);

    const totalConsumed = React.useMemo(
        () => chartData.reduce((acc, curr) => acc + curr.value, 0),
        [chartData],
    );

    const currentMonthCons = topConsumers?.reduce((acc, curr) => acc + Number(curr.toner_count), 0) || 0;

    if (isHistoryLoading || isConsumersLoading) {
        return (
            <div className="flex items-center justify-center min-h-[400px]">
                <div className="w-12 h-12 border-4 border-slate-100 border-t-guinda-700 rounded-full animate-spin" />
            </div>
        );
    }

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 min-h-full">
            <div className="lg:col-span-2 flex flex-col gap-6">
                <DashboardCard className="min-h-[400px] flex flex-col">
                    <div className="flex flex-col md:flex-row md:items-start justify-between mb-4 gap-4">
                        <div>
                            <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-1">
                                <Package className="w-4 h-4 text-guinda-700" />
                                Cartuchos detectados como cambiados
                            </h3>
                            <div className="flex items-baseline gap-2">
                                <span className="text-3xl font-semibold text-slate-900 tabular-nums">
                                    {totalConsumed.toLocaleString()}
                                </span>
                                <div className="flex flex-col">
                                    <span className="text-sm text-slate-600">cambios en el año</span>
                                    <span className="text-xs text-slate-400">Acumulado {selectedYear}</span>
                                </div>
                            </div>
                        </div>

                        <div className="relative">
                            <select
                                value={selectedYear}
                                onChange={(e) => setSelectedYear(Number(e.target.value))}
                                className="appearance-none cursor-pointer bg-white border border-slate-200 py-2 px-4 pr-9 rounded-lg text-sm text-slate-700"
                            >
                                {[2024, 2025, 2026].map((y) => (
                                    <option key={y} value={y}>
                                        {y}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        </div>
                    </div>

                    <div className="flex-1 w-full min-h-[280px] mt-2">
                        <ResponsiveContainer width="100%" height={280}>
                            <BarChart data={chartData} margin={{ top: 12, right: 8, left: -12, bottom: 8 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8e6e1" />
                                <XAxis
                                    dataKey="name"
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: BRAND.grayDark, fontSize: 11 }}
                                />
                                <YAxis
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: BRAND.grayDark, fontSize: 11 }}
                                    allowDecimals={false}
                                />
                                <Tooltip
                                    cursor={{ fill: 'rgba(159, 34, 65, 0.06)' }}
                                    content={({ active, payload }) => {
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
                                <Bar
                                    dataKey="value"
                                    fill={BRAND.guinda}
                                    radius={[4, 4, 0, 0]}
                                    maxBarSize={36}
                                />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </DashboardCard>

                <TonerPrinterStatsWidget />
            </div>

            <div className="lg:col-span-1 flex flex-col gap-6">
                <div className="flex justify-between items-center bg-white p-4 rounded-xl shadow-sm border border-slate-100 shrink-0">
                    <h3 className="text-sm font-semibold text-slate-600">Periodo</h3>
                    <MonthYearFilter
                        month={selectedMonth}
                        year={selectedYear}
                        onMonthChange={setSelectedMonth}
                        onYearChange={setSelectedYear}
                    />
                </div>

                <div className="grid grid-cols-2 gap-4 shrink-0">
                    <DashboardCard className="p-4 flex flex-col justify-center min-h-[100px]">
                        <p className="text-xs text-slate-500 mb-1">Cartuchos del mes</p>
                        <p className="text-xl font-semibold text-slate-800 tabular-nums">
                            {currentMonthCons.toLocaleString()}
                        </p>
                    </DashboardCard>
                    <DashboardCard className="p-4 flex flex-col justify-center min-h-[100px]">
                        <p className="text-xs text-slate-500 mb-1">Variación vs mes anterior</p>
                        {(() => {
                            const prevMonthIdx = selectedMonth === 1 ? 11 : selectedMonth - 2;
                            const prevYearValue = selectedMonth === 1 ? selectedYear - 1 : selectedYear;
                            const prevMonthData = history?.find(
                                (d) => d.month === prevMonthIdx + 1 && d.year === prevYearValue,
                            );
                            const prevValue = prevMonthData?.changes || 0;
                            const diff = prevValue > 0 ? ((currentMonthCons - prevValue) / prevValue) * 100 : 0;
                            const isIncrease = diff > 0;
                            const absDiff = Math.abs(Math.round(diff));

                            if (prevValue === 0) {
                                return <p className="text-sm text-slate-500">Sin histórico</p>;
                            }

                            return (
                                <div className="flex flex-col">
                                    <p
                                        className={cn(
                                            'text-sm font-semibold flex items-center gap-1',
                                            isIncrease ? 'text-guinda-700' : 'text-institucional-verde',
                                        )}
                                    >
                                        {isIncrease ? '+' : '-'}
                                        {absDiff}%
                                        <TrendingUp className={cn('w-3 h-3', isIncrease ? '' : 'rotate-180')} />
                                    </p>
                                    <p className="text-xs text-slate-400">cambios de cartucho</p>
                                </div>
                            );
                        })()}
                    </DashboardCard>
                </div>

                <DashboardCard className="flex-1 p-6 flex flex-col min-h-0">
                    <h3 className="text-sm font-semibold text-slate-700 mb-4">
                        Cartuchos detectados como cambiados
                    </h3>

                    <div className="flex-1 overflow-hidden">
                        {!topConsumers || topConsumers.length === 0 ? (
                            <div className="h-[400px] flex flex-col items-center justify-center text-slate-400">
                                <Droplet className="w-10 h-10 mb-2 opacity-40" />
                                <p className="text-sm text-center">Sin cambios este mes</p>
                            </div>
                        ) : (
                            <div className="h-[450px] overflow-y-auto pr-2 custom-scrollbar">
                                <table className="w-full text-left border-separate border-spacing-y-2">
                                    <thead>
                                        <tr className="text-xs text-slate-500 border-b border-slate-100">
                                            <th className="pb-3 pl-2 font-medium">Equipo / Ubicación</th>
                                            <th className="pb-3 text-right pr-2 font-medium">Cambios</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {topConsumers.map((consumer, idx) => {
                                            const isExpanded = expandedRow === consumer.assetId;
                                            const tonerBrand = consumer.printerName
                                                ? consumer.printerName.split(' ')[0]
                                                : 'IMPRESORA';

                                            return (
                                                <React.Fragment key={consumer.assetId}>
                                                    <tr
                                                        className={cn(
                                                            'group cursor-pointer transition-colors',
                                                            isExpanded ? 'bg-guinda-50/50' : 'hover:bg-slate-50',
                                                        )}
                                                        onClick={() =>
                                                            setExpandedRow(isExpanded ? null : consumer.assetId)
                                                        }
                                                    >
                                                        <td className="py-3 px-2 rounded-l-lg">
                                                            <div className="flex flex-col">
                                                                <span className="text-sm font-medium text-slate-700 group-hover:text-guinda-700">
                                                                    {idx + 1}.{' '}
                                                                    {consumer.printerName ||
                                                                        `Asset ${consumer.assetId}`}
                                                                </span>
                                                                <span className="text-xs text-slate-400 mt-0.5">
                                                                    {consumer.areaName || 'Sin área'}
                                                                </span>
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-2 text-right rounded-r-lg">
                                                            <div className="flex items-center justify-end gap-2">
                                                                <span className="text-sm font-semibold text-slate-800 tabular-nums">
                                                                    {consumer.toner_count}
                                                                </span>
                                                                {isExpanded ? (
                                                                    <ChevronUp className="w-3 h-3 text-slate-300" />
                                                                ) : (
                                                                    <ChevronDown className="w-3 h-3 text-slate-300" />
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>

                                                    {isExpanded && consumer.events && (
                                                        <tr>
                                                            <td colSpan={2} className="px-1 py-1">
                                                                <div className="flex flex-col gap-2 p-3 bg-white rounded-lg border border-slate-100 mb-2 mt-1 mx-1">
                                                                    <h4 className="text-xs font-semibold text-guinda-700 flex items-center gap-2 mb-1">
                                                                        <Calendar className="w-3 h-3" /> Historial de
                                                                        reemplazo
                                                                    </h4>
                                                                    <div className="grid gap-1.5">
                                                                        {consumer.events.map((ev, i) => {
                                                                            const eventDate = new Date(ev.date);
                                                                            return (
                                                                                <div
                                                                                    key={i}
                                                                                    className="flex items-center justify-between bg-slate-50 border border-slate-100 p-2 rounded-lg"
                                                                                >
                                                                                    <div className="flex items-center gap-2">
                                                                                        <div className="w-6 h-6 rounded-full bg-amber-50 flex items-center justify-center">
                                                                                            <PackageOpen className="w-3 h-3 text-amber-700" />
                                                                                        </div>
                                                                                        <div>
                                                                                            <p className="text-xs font-medium text-slate-700">
                                                                                                Tóner {tonerBrand}
                                                                                            </p>
                                                                                            <p className="text-[10px] text-slate-400">
                                                                                                {ev.type}
                                                                                            </p>
                                                                                        </div>
                                                                                    </div>
                                                                                    <div className="text-right">
                                                                                        <p className="text-xs font-medium text-slate-600">
                                                                                            {eventDate.toLocaleDateString(
                                                                                                'es-MX',
                                                                                                {
                                                                                                    day: '2-digit',
                                                                                                    month: 'short',
                                                                                                },
                                                                                            )}
                                                                                        </p>
                                                                                        <p className="text-[10px] text-slate-400">
                                                                                            {eventDate.toLocaleTimeString(
                                                                                                'es-MX',
                                                                                                {
                                                                                                    hour: '2-digit',
                                                                                                    minute: '2-digit',
                                                                                                },
                                                                                            )}
                                                                                        </p>
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </DashboardCard>
            </div>
        </div>
    );
};
