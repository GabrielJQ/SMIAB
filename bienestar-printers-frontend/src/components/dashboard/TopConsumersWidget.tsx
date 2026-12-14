'use client';

import React from 'react';
import { useUnitTopCombined } from '@/hooks/useUnitTopCombined';
import { Activity, Package } from 'lucide-react';
import { DashboardCard } from '@/components/ui/DashboardCard';

/**
 * Top consumidores: páginas impresas vs cambios de cartucho (métricas separadas).
 */
export const TopConsumersWidget: React.FC = () => {
    const { data: response, isLoading } = useUnitTopCombined();
    const printers = response?.data || [];
    const periodLabel = response?.periodLabel || '';

    if (isLoading) {
        return (
            <DashboardCard className="min-h-[400px] flex items-center justify-center">
                <div className="w-8 h-8 border-4 border-slate-100 border-t-guinda-700 rounded-full animate-spin" />
            </DashboardCard>
        );
    }

    return (
        <DashboardCard className="p-6 flex flex-col min-h-0 h-full">
            <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-5">
                <Activity className="w-4 h-4 text-guinda-700" />
                Top consumidores
                {periodLabel && <span className="text-slate-400 font-normal">— {periodLabel}</span>}
            </h3>

            <div className="overflow-y-auto space-y-6 pr-1 flex-1 min-h-0">
                {printers.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-slate-400">
                        <Activity className="w-10 h-10 mb-2 opacity-40" />
                        <p className="text-sm text-center">Sin datos en el periodo</p>
                    </div>
                ) : (
                    printers.map((printer, idx) => {
                        const maxImpressions = printers[0].impressions || 1;
                        const maxToners = Math.max(...printers.map((p) => p.tonerChanges)) || 1;
                        const printPercentage = (printer.impressions / maxImpressions) * 100;
                        const tonerPercentage = (printer.tonerChanges / maxToners) * 100;

                        return (
                            <div key={printer.printerId} className="flex flex-col gap-3 shrink-0">
                                <div className="flex justify-between items-center">
                                    <span className="text-sm font-medium text-slate-700">
                                        {idx + 1}. {printer.name}
                                    </span>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3">
                                    <div className="flex flex-col gap-1.5">
                                        <div className="flex justify-between text-xs">
                                            <div className="flex items-center gap-1.5 text-guinda-700">
                                                <Activity size={12} />
                                                <span>Documentos impresos (páginas)</span>
                                            </div>
                                            <span className="text-slate-600 tabular-nums">
                                                {printer.impressions.toLocaleString()} pág.
                                            </span>
                                        </div>
                                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-guinda-700 rounded-full transition-all duration-500"
                                                style={{ width: `${printPercentage}%` }}
                                            />
                                        </div>
                                    </div>

                                    <div className="flex flex-col gap-1.5">
                                        <div className="flex justify-between text-xs">
                                            <div className="flex items-center gap-1.5 text-institucional-verde">
                                                <Package size={12} />
                                                <span>Cartuchos detectados como cambiados</span>
                                            </div>
                                            <span className="text-slate-600 tabular-nums">
                                                {printer.tonerChanges} camb.
                                            </span>
                                        </div>
                                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-institucional-verde rounded-full transition-all duration-500"
                                                style={{ width: `${tonerPercentage}%` }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </DashboardCard>
    );
};
