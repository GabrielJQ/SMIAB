"use client";

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { PrinterComparison } from '@/types/printer';
import { Globe, FileUp, ChevronDown, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { DashboardCard } from '@/components/ui/DashboardCard';
import { BaseBarChart } from '@/components/ui/charts/BaseBarChart';
import { BRAND, CHART_COLORS, MONTH_NAMES } from '@/lib/constants';
import { useModalStore } from '@/store/useModalStore';
import { useExportModalStore } from '@/store/useExportModalStore';
import { toast } from 'react-hot-toast';
import { ConfirmActionModal } from '@/components/ui/ConfirmActionModal';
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

const fetchUnitHistory = async (year: number): Promise<{currentYear: PrinterComparison[], previousYear: PrinterComparison[]}> => {
    // We always request month 12 to get the full year history from the backend
    const [currentRes, previousRes] = await Promise.all([
        api.get('/printers/unit/history', { params: { year, month: 12 } }),
        api.get('/printers/unit/history', { params: { year: year - 1, month: 12 } })
    ]);
    return {
        currentYear: currentRes.data,
        previousYear: previousRes.data
    };
};

interface ChartData {
    name: string;
    value: number;
    previousValue: number;
    color: string;
    fullName?: string;
    monthOverMonthDelta?: number;
}

export const GeneralStatsWidget = () => {
    const now = new Date();
    const [selectedYear, setSelectedYear] = useState(now.getFullYear());
    const { openImportModal } = useModalStore();
    const { openExportModal } = useExportModalStore();
    const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
    const [isExecutingClosure, setIsExecutingClosure] = useState(false);

    const { data: historyData, isLoading, refetch } = useQuery({
        queryKey: ['unit-history', selectedYear],
        queryFn: () => fetchUnitHistory(selectedYear),
    });

    const currentYear = new Date().getFullYear();
    const years = Array.from({ length: currentYear - 2024 + 1 }, (_, i) => 2024 + i);

    let chartData: ChartData[] = [];
    let totalProduction = 0;

    if (historyData) {
        // VIEW: HISTORICAL UNIT STATS (12 MONTHS COMPOSED CHART)
        const yearData = historyData.currentYear.filter(d => d.year === selectedYear);
        const prevYearData = historyData.previousYear.filter(d => d.year === (selectedYear - 1));

        // Generate strict 12-month array
        chartData = Array.from({ length: 12 }, (_, index) => {
            const iterMonth = index + 1;
            const dbRecord = yearData.find(d => d.month === iterMonth);
            const prevDbRecord = prevYearData.find(d => d.month === iterMonth);
            
            const value = dbRecord ? (dbRecord.print_total ?? 0) : 0;
            const previousValue = prevDbRecord ? (prevDbRecord.print_total ?? 0) : 0;

            const prevMonthDbRecord = yearData.find(d => d.month === iterMonth - 1);
            const prevMonthValue = prevMonthDbRecord ? (prevMonthDbRecord.print_total ?? 0) : 0;
            let monthOverMonthDelta = 0;
            if (prevMonthValue > 0) {
                monthOverMonthDelta = ((value - prevMonthValue) / prevMonthValue) * 100;
            } else if (value > 0) {
                monthOverMonthDelta = 100;
            }

            return {
                name: `${MONTH_NAMES[index]}`,
                fullName: `${MONTH_NAMES[index]} ${selectedYear}`,
                value: value,
                previousValue: previousValue,
                monthOverMonthDelta: monthOverMonthDelta,
                color: CHART_COLORS[index % CHART_COLORS.length]
            };
        });

        // Current Year Total (YTD or Full Year)
        totalProduction = chartData.reduce((acc, curr) => acc + curr.value, 0);
    }

    if (isLoading) return (
        <DashboardCard className="flex flex-col items-center justify-center font-bold text-slate-400 italic">
            <div className="w-12 h-12 border-4 border-slate-100 border-t-slate-400 rounded-full animate-spin mb-4"></div>
            <p className="text-sm text-slate-500 text-center">Cargando producción…</p>
        </DashboardCard>
    );

    const handleManualClose = async () => {
        setIsExecutingClosure(true);
        const toastId = toast.loading('Guardando el cierre del mes…');
        try {
            await api.post('/printers/sync/monthly-closing');
            toast.success('Cierre del mes guardado correctamente', { id: toastId });
            refetch();
            setIsConfirmModalOpen(false);
        } catch (error) {
            console.error(error);
            toast.error('No se pudo guardar el cierre del mes', { id: toastId });
        } finally {
            setIsExecutingClosure(false);
        }
    };

    const isEndOfMonth = () => {
        const today = new Date();
        const year = today.getFullYear();
        const month = today.getMonth();
        const lastDay = new Date(year, month + 1, 0).getDate();
        // Activar a partir de los últimos 4 días del mes (ej: del 28 al 31 en marzo)
        return today.getDate() > (lastDay - 4);
    };

    const isMonthClosed = () => {
        if (!historyData) return false;
        const currentMonth = new Date().getMonth() + 1;
        const currentYearValue = new Date().getFullYear();
        
        const currentMonthData = historyData.currentYear.find(d => d.month === currentMonth && d.year === currentYearValue);
        // Si el mes actual ya tiene datos de producción, significa que el cierre ya se ejecutó con éxito.
        return currentMonthData !== undefined && (currentMonthData.print_total ?? 0) > 0;
    };

    // MODO NORMAL:
    // El UI solo debe activarse si estamos en la pestaña del año actual. No para años pasados.
    const showClosureUI = selectedYear === currentYear && isEndOfMonth() && !isMonthClosed();

    return (
        <div className="flex flex-col w-full h-full gap-4">
            {showClosureUI && (
                <div className="bg-orange-50 border border-orange-200 text-orange-700 px-4 py-3 rounded-xl flex items-center gap-3 relative z-10 shadow-sm animate-in fade-in slide-in-from-top-4 duration-500 flex-none">
                    <AlertTriangle className="w-5 h-5 flex-shrink-0 animate-pulse" />
                    <div>
                        <p className="text-sm font-semibold">Falta guardar el cierre del mes</p>
                        <p className="text-xs opacity-90">El mes está por terminar. Usa el botón «Cierre mensual» para guardar las páginas impresas en el historial.</p>
                    </div>
                </div>
            )}
            <DashboardCard minHeight="min-h-[520px]" className="flex flex-col h-auto">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between mb-6 relative z-10 gap-4">
                    <div>
                        <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-1">
                            <Globe className="w-4 h-4 text-guinda-700" />
                            Documentos impresos (páginas)
                        </h3>
                        <div className="flex items-baseline gap-3">
                            <span className="text-3xl font-semibold text-slate-900 leading-none tabular-nums">
                                {totalProduction.toLocaleString()}
                            </span>
                            <div className="flex flex-col">
                                <span className="text-sm font-medium text-slate-600">
                                    Páginas en el año
                                </span>
                                <span className="text-xs text-slate-400">
                                    Año {selectedYear}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-3 shrink-0">
                        {/* Grupo: Gestión del Periodo */}
                        <div className="flex items-center bg-slate-50 p-1.5 rounded-2xl border border-slate-100 gap-2">
                            {/* Year Selector */}
                            <div className="relative group">
                                <select
                                    value={selectedYear}
                                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                                    className="appearance-none cursor-pointer bg-white border border-slate-200 py-2 px-4 pr-9 rounded-xl text-[10px] font-bold text-slate-600 uppercase tracking-widest shadow-sm transition-all hover:border-guinda-200 focus:outline-none focus:ring-2 focus:ring-guinda-500/10 outline-none"
                                >
                                    {years.map((y) => (
                                        <option key={y} value={y}>{y}</option>
                                    ))}
                                </select>
                                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 pointer-events-none" />
                            </div>

                            <button 
                                onClick={() => setIsConfirmModalOpen(true)}
                                className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-5 py-2 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all hover:shadow-md active:scale-95 shadow-sm"
                            >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                Cierre mensual
                            </button>
                        </div>

                        {/* Grupo: Acciones de Datos */}
                        <div className="flex items-center gap-2">
                            <button 
                                onClick={() => openExportModal()}
                                title="Exportar Reporte"
                                className="p-2.5 bg-white hover:bg-guinda-50 text-slate-400 hover:text-guinda-700 border border-slate-200 rounded-xl transition-all hover:border-guinda-200 group"
                            >
                                <Download className="w-4 h-4" />
                            </button>

                            <button 
                                onClick={() => openImportModal(() => refetch())}
                                title="Importar Historial"
                                className="p-2.5 bg-white hover:bg-slate-50 text-slate-400 hover:text-slate-700 border border-slate-200 rounded-xl transition-all hover:border-slate-300 group"
                            >
                                <FileUp className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                </div>

                <div className="w-full h-[350px] mt-4 relative z-10 shrink-0">
                    {(!historyData) ? (
                        <div className="h-full flex flex-col items-center justify-center opacity-50">
                            <Globe className="w-12 h-12 text-slate-300 mb-4" />
                            <p className="text-sm text-slate-400">Sin datos disponibles</p>
                        </div>
                    ) : (
                        <ResponsiveContainer width="100%" height={350}>
                            <BarChart
                                data={chartData}
                                margin={{ top: 16, right: 8, left: -12, bottom: 8 }}
                            >
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8e6e1" />
                                <XAxis
                                    dataKey="name"
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: BRAND.grayDark, fontSize: 11 }}
                                    dy={8}
                                />
                                <YAxis
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: BRAND.grayDark, fontSize: 11 }}
                                    tickFormatter={(value) =>
                                        value >= 1000 ? `${(value / 1000).toFixed(0)}k` : String(value)
                                    }
                                />
                                <Tooltip
                                    cursor={{ fill: 'rgba(159, 34, 65, 0.06)' }}
                                    content={({ active, payload }) => {
                                        if (active && payload && payload.length) {
                                            const data = payload[0].payload;
                                            return (
                                                <div className="bg-white p-3 rounded-lg shadow-md border border-slate-200 min-w-[150px]">
                                                    <p className="text-xs font-medium text-slate-500 mb-2">{data.fullName}</p>
                                                    <div className="space-y-1.5 text-sm">
                                                        <div className="flex justify-between gap-4">
                                                            <span className="text-slate-500">{selectedYear}</span>
                                                            <span className="font-semibold text-guinda-800 tabular-nums">
                                                                {data.value.toLocaleString()} pág.
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-4 border-t border-slate-100 pt-1.5">
                                                            <span className="text-slate-500">{selectedYear - 1}</span>
                                                            <span className="font-medium text-slate-600 tabular-nums">
                                                                {data.previousValue.toLocaleString()} pág.
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        }
                                        return null;
                                    }}
                                />
                                <Legend
                                    wrapperStyle={{ fontSize: 12 }}
                                    formatter={(value) =>
                                        value === 'value' ? String(selectedYear) : String(selectedYear - 1)
                                    }
                                />
                                <Bar
                                    dataKey="previousValue"
                                    name="previousValue"
                                    fill={BRAND.sand}
                                    radius={[4, 4, 0, 0]}
                                    maxBarSize={28}
                                />
                                <Bar
                                    dataKey="value"
                                    name="value"
                                    fill={BRAND.guinda}
                                    radius={[4, 4, 0, 0]}
                                    maxBarSize={28}
                                />
                            </BarChart>
                        </ResponsiveContainer>
                    )}
                </div>
            </DashboardCard>

            <ConfirmActionModal 
                isOpen={isConfirmModalOpen}
                onClose={() => setIsConfirmModalOpen(false)}
                onConfirm={handleManualClose}
                isExecuting={isExecutingClosure}
                title="Guardar cierre del mes"
                description={
                    <>
                        ¿Quieres guardar las páginas impresas de este mes?
                        <br /><br />
                        Se registrará el avance de <b>todas las impresoras</b> de la unidad. Esta acción no se puede deshacer.
                    </>
                }
                confirmText="Guardar cierre"
            />
        </div>
    );
};
