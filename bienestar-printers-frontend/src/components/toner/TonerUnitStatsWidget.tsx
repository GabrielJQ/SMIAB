"use client";

import React, { useState } from 'react';
import { useUnitTonerStats } from '@/hooks/useUnitTonerStats';
import { Package, TrendingUp, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DashboardCard } from '@/components/ui/DashboardCard';
import { BRAND, CHART_COLORS, MONTH_NAMES } from '@/lib/constants';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Legend,
} from 'recharts';

interface TonerUnitStatsWidgetProps {
    compact?: boolean;
}

export const TonerUnitStatsWidget: React.FC<TonerUnitStatsWidgetProps> = ({ compact = false }) => {
    const now = new Date();
    const [selectedYear, setSelectedYear] = useState(now.getFullYear());
    const { data: history, isLoading: isLoadingCurrent } = useUnitTonerStats(selectedYear, 12);
    const { data: prevHistory, isLoading: isLoadingPrev } = useUnitTonerStats(selectedYear - 1, 12);

    const isLoading = isLoadingCurrent || isLoadingPrev;
    const currentYear = new Date().getFullYear();
    const years = Array.from({ length: currentYear - 2024 + 1 }, (_, i) => 2024 + i);

    const chartData = React.useMemo(() => {
        if (!history) return [];
        return Array.from({ length: 12 }, (_, index) => {
            const iterMonth = index + 1;
            const dbRecord = history.find((d) => d.month === iterMonth);
            const prevDbRecord = prevHistory?.find((d) => d.month === iterMonth);
            const value = dbRecord ? dbRecord.changes : 0;
            const prevValue = prevDbRecord ? prevDbRecord.changes : 0;

            return {
                name: MONTH_NAMES[index],
                fullName: `${MONTH_NAMES[index]} ${selectedYear}`,
                value,
                prevValue,
                color: CHART_COLORS[index % CHART_COLORS.length],
            };
        });
    }, [history, prevHistory, selectedYear]);

    const totalConsumed = React.useMemo(
        () => history?.reduce((acc, curr) => acc + curr.changes, 0) || 0,
        [history],
    );

    const yearOverYearDelta = React.useMemo(() => {
        const prevTotal = prevHistory?.reduce((acc, curr) => acc + curr.changes, 0) || 0;
        if (prevTotal <= 0) return null;
        return ((totalConsumed - prevTotal) / prevTotal) * 100;
    }, [prevHistory, totalConsumed]);

    if (isLoading) {
        return (
            <DashboardCard className={cn('flex items-center justify-center', compact ? 'min-h-[200px]' : 'min-h-[350px]')}>
                <div className="flex flex-col items-center gap-3">
                    <div className="w-10 h-10 border-4 border-slate-100 border-t-guinda-700 rounded-full animate-spin" />
                    <p className="text-sm text-slate-500">Cargando cartuchos…</p>
                </div>
            </DashboardCard>
        );
    }

    return (
        <DashboardCard className="min-h-[400px] flex flex-col h-full">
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
                            {yearOverYearDelta !== null && (
                                <span
                                    className={cn(
                                        'text-xs font-medium flex items-center gap-0.5',
                                        yearOverYearDelta >= 0 ? 'text-guinda-700' : 'text-institucional-verde',
                                    )}
                                >
                                    <TrendingUp className="w-3 h-3" />
                                    {yearOverYearDelta >= 0 ? '+' : ''}
                                    {yearOverYearDelta.toFixed(1)}% vs {selectedYear - 1}
                                </span>
                            )}
                        </div>
                    </div>
                </div>

                {!compact && (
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
                )}
            </div>

            <div className="w-full mt-2 flex-1 min-h-[280px]">
                {!history || history.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-slate-400">
                        <Package className="w-10 h-10 mb-2 opacity-40" />
                        <p className="text-sm">Sin cambios registrados</p>
                    </div>
                ) : (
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
                                cursor={{ fill: 'rgba(35, 91, 78, 0.06)' }}
                                content={({ active, payload }) => {
                                    if (!active || !payload?.length) return null;
                                    const data = payload[0].payload;
                                    return (
                                        <div className="bg-white p-3 rounded-lg shadow-md border border-slate-200 text-sm">
                                            <p className="text-xs text-slate-500 mb-2">{data.fullName}</p>
                                            <div className="flex justify-between gap-4">
                                                <span>{selectedYear}</span>
                                                <span className="font-semibold text-guinda-800">
                                                    {data.value} cambios
                                                </span>
                                            </div>
                                            <div className="flex justify-between gap-4 mt-1 text-slate-600">
                                                <span>{selectedYear - 1}</span>
                                                <span>{data.prevValue} cambios</span>
                                            </div>
                                        </div>
                                    );
                                }}
                            />
                            <Legend
                                wrapperStyle={{ fontSize: 12 }}
                                formatter={(value) =>
                                    value === 'value' ? String(selectedYear) : String(selectedYear - 1)
                                }
                            />
                            <Bar
                                dataKey="prevValue"
                                name="prevValue"
                                fill={BRAND.sand}
                                radius={[4, 4, 0, 0]}
                                maxBarSize={28}
                            />
                            <Bar
                                dataKey="value"
                                name="value"
                                fill={BRAND.green}
                                radius={[4, 4, 0, 0]}
                                maxBarSize={28}
                            />
                        </BarChart>
                    </ResponsiveContainer>
                )}
            </div>
        </DashboardCard>
    );
};
