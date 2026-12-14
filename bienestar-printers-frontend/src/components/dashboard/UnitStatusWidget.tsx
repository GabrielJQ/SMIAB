"use client";

import React from 'react';
import { useOperationalStatus } from '@/hooks/useOperationalStatus';
import { Activity } from 'lucide-react';
import { DashboardCard } from '@/components/ui/DashboardCard';
import { useDashboardStore } from '@/store/useDashboardStore';

/**
 * Resumen operativo de la unidad: total, en línea y fuera de línea.
 */
export const UnitStatusWidget = () => {
    const { data: stats } = useOperationalStatus();
    const { unitName } = useDashboardStore();
    const currentStats = stats || { total: 0, online: 0, offline: 0 };

    return (
        <DashboardCard minHeight="min-h-[200px]" className="flex flex-col justify-between h-auto">
            <div className="flex items-center justify-between relative z-10">
                <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-guinda-700" />
                    Estado de impresoras
                </h3>
            </div>

            <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 mb-4 relative z-10">
                <div className="bg-white/60 border border-slate-200/60 p-3 rounded-xl text-center flex flex-col justify-center items-center">
                    <div className="text-3xl font-semibold text-slate-800 leading-none mb-1 tabular-nums">
                        {currentStats.total}
                    </div>
                    <div className="text-xs text-slate-500">Total</div>
                </div>
                <div className="bg-emerald-50/50 border border-emerald-100/50 p-3 rounded-xl text-center flex flex-col justify-center items-center">
                    <div className="text-3xl font-semibold text-emerald-600 leading-none mb-1 tabular-nums">
                        {currentStats.online}
                    </div>
                    <div className="text-xs text-emerald-700/80">En línea</div>
                </div>
                <div className="bg-red-50/50 border border-red-100/50 p-3 rounded-xl text-center flex flex-col justify-center items-center">
                    <div className="text-3xl font-semibold text-red-600 leading-none mb-1 tabular-nums">
                        {currentStats.offline}
                    </div>
                    <div className="text-xs text-red-700/80">Fuera de línea</div>
                </div>
            </div>

            <p className="text-xs text-slate-400 text-center relative z-10">
                {unitName || 'Unidad de Bienestar'}
            </p>
        </DashboardCard>
    );
};
