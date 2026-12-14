'use client';

import React, { useMemo, useState } from 'react';
import { useAttentionRequired, AttentionRequiredPrinter } from '@/hooks/useAttentionRequired';
import {
    AlertTriangle,
    ShieldAlert,
    Droplets,
    ArrowRight,
    CheckCircle2,
    Loader2,
    CheckCheck,
} from 'lucide-react';
import { DashboardCard } from '@/components/ui/DashboardCard';
import { ConfirmActionModal } from '@/components/ui/ConfirmActionModal';
import { toast } from 'react-hot-toast';

type ResolveMode = 'one' | 'all' | 'selected';

/**
 * @component AttentionPrintersWidget
 * @description Lista de alertas pendientes con altura acotada (scroll interno),
 * selección múltiple y resolución en lote para no atender una por una.
 */
export const AttentionPrintersWidget: React.FC = () => {
    const { data: alerts, isLoading, resolveAlert, resolveAlerts, isResolving } =
        useAttentionRequired();
    const [selectedAlert, setSelectedAlert] = useState<AttentionRequiredPrinter | null>(null);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [resolveMode, setResolveMode] = useState<ResolveMode>('one');
    const [bulkOpen, setBulkOpen] = useState(false);

    const sortedAlerts = useMemo(() => {
        if (!alerts) return [];
        const rank: Record<string, number> = {
            SUSPICIOUS_SWAP: 0,
            PREMATURE_CHANGE: 1,
            TONER_LOW: 2,
        };
        return [...alerts].sort(
            (a, b) => (rank[a.type] ?? 9) - (rank[b.type] ?? 9) ||
                new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
    }, [alerts]);

    if (isLoading) {
        return (
            <DashboardCard minHeight="min-h-[200px]" className="h-auto flex items-center justify-center">
                <Loader2 className="w-8 h-8 text-guinda-700 animate-spin" />
            </DashboardCard>
        );
    }

    if (!sortedAlerts.length) {
        return (
            <DashboardCard
                minHeight="min-h-[200px]"
                className="h-auto p-6 flex flex-col items-center justify-center opacity-60 group border-dashed border-2 border-slate-100 hover:border-guinda-100 transition-colors"
            >
                <div className="w-12 h-12 rounded-full bg-slate-50 flex items-center justify-center mb-3 group-hover:bg-guinda-50 transition-colors">
                    <CheckCircle2 className="text-slate-300 group-hover:text-guinda-500 w-6 h-6" />
                </div>
                <p className="text-xs font-bold text-slate-400 uppercase tracking-widest text-center">
                    Sin alertas pendientes
                </p>
                <p className="text-[10px] text-slate-400 mt-1 italic font-medium">Todo bajo control</p>
            </DashboardCard>
        );
    }

    const allSelected =
        sortedAlerts.length > 0 && selectedIds.size === sortedAlerts.length;

    const toggleId = (id: string) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleAll = () => {
        if (allSelected) setSelectedIds(new Set());
        else setSelectedIds(new Set(sortedAlerts.map((a) => a.alertId)));
    };

    const handleResolveOne = async () => {
        if (!selectedAlert) return;
        try {
            await resolveAlert(selectedAlert.alertId);
            setSelectedIds((prev) => {
                const next = new Set(prev);
                next.delete(selectedAlert.alertId);
                return next;
            });
            toast.success('Alerta marcada como atendida');
            setSelectedAlert(null);
        } catch {
            toast.error('No se pudo atender la alerta');
        }
    };

    const handleResolveBulk = async () => {
        const ids =
            resolveMode === 'all'
                ? sortedAlerts.map((a) => a.alertId)
                : Array.from(selectedIds);
        if (!ids.length) return;
        try {
            const result = await resolveAlerts(ids);
            setSelectedIds(new Set());
            setBulkOpen(false);
            if (result.failed > 0) {
                toast.error(`Atendidas ${result.ok} de ${result.total}; ${result.failed} fallaron`);
            } else {
                toast.success(
                    result.total === 1
                        ? 'Alerta marcada como atendida'
                        : `${result.total} alertas marcadas como atendidas`,
                );
            }
        } catch {
            toast.error('No se pudieron atender las alertas');
        }
    };

    const getAlertIcon = (type: string) => {
        switch (type) {
            case 'SUSPICIOUS_SWAP':
                return <ShieldAlert className="text-red-500" size={16} />;
            case 'PREMATURE_CHANGE':
                return <AlertTriangle className="text-amber-500" size={16} />;
            default:
                return <Droplets className="text-guinda-600" size={16} />;
        }
    };

    const getAlertLabel = (type: string) => {
        switch (type) {
            case 'SUSPICIOUS_SWAP':
                return 'Cambio Sospechoso';
            case 'PREMATURE_CHANGE':
                return 'Cambio Prematuro';
            case 'TONER_LOW':
                return 'Tóner Bajo';
            default:
                return 'Atención Requerida';
        }
    };

    const getAlertColor = (type: string) => {
        switch (type) {
            case 'SUSPICIOUS_SWAP':
                return 'bg-red-50 text-red-700 border-red-100';
            case 'PREMATURE_CHANGE':
                return 'bg-amber-50 text-amber-700 border-amber-100';
            default:
                return 'bg-guinda-50 text-guinda-700 border-guinda-100';
        }
    };

    const getAlertDescription = (alert: AttentionRequiredPrinter) => {
        const { type, metadata } = alert;
        const atDate = new Date(alert.createdAt).toLocaleString('es-MX', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
        });

        switch (type) {
            case 'SUSPICIOUS_SWAP':
                return (
                    <div className="space-y-4">
                        <p>
                            Se ha detectado una caída drástica e inusual de nivel de tóner
                            (Swap) en este equipo.
                        </p>
                        <div className="bg-red-50 p-3 rounded-xl border border-red-100 flex justify-between items-center text-xs font-bold">
                            <span className="text-red-600 uppercase tracking-tighter">
                                Nivel Anterior: {metadata.oldLevel}%
                            </span>
                            <ArrowRight size={14} className="text-red-400" />
                            <span className="text-red-800 uppercase tracking-tighter">
                                Nivel Actual: {metadata.newLevel}%
                            </span>
                        </div>
                        <p className="text-[10px] italic">Detectado el {atDate}</p>
                    </div>
                );
            case 'PREMATURE_CHANGE':
                return (
                    <div className="space-y-4">
                        <p>
                            Se realizó un cambio de cartucho cuando el anterior aún tenía
                            una vida útil considerable (Desperdicio).
                        </p>
                        <div className="bg-amber-50 p-3 rounded-xl border border-amber-100 flex justify-between items-center text-xs font-bold">
                            <span className="text-amber-600 uppercase tracking-tighter">
                                Vida Restante: {metadata.oldLevel}%
                            </span>
                            <ArrowRight size={14} className="text-amber-400" />
                            <span className="text-amber-800 uppercase tracking-tighter">
                                Nuevo Cartucho: {metadata.newLevel}%
                            </span>
                        </div>
                        <p className="text-[10px] italic">Detectado el {atDate}</p>
                    </div>
                );
            default:
                return (
                    <div className="space-y-4">
                        <p>
                            El nivel de tóner ha llegado a un punto crítico (
                            {metadata.level || alert.printer.tonerLevel}%) y requiere
                            reposición inmediata.
                        </p>
                        <p className="text-[10px] italic">Reportado el {atDate}</p>
                    </div>
                );
        }
    };

    const bulkCount =
        resolveMode === 'all' ? sortedAlerts.length : selectedIds.size;

    return (
        <>
            <DashboardCard
                minHeight="min-h-0"
                className="p-5 md:p-6 flex flex-col h-auto bg-white"
            >
                <div className="flex items-center gap-2 mb-4 shrink-0">
                    <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest flex items-center gap-2 min-w-0">
                        <AlertTriangle className="w-4 h-4 text-guinda-600 shrink-0" />
                        <span>Atención</span>
                        <span className="ml-1 bg-guinda-600 text-white px-2 py-0.5 rounded-full text-[10px] tracking-tight shrink-0">
                            {sortedAlerts.length}
                        </span>
                    </h3>
                </div>

                <div className="flex items-center gap-2 mb-3 shrink-0 flex-wrap">
                    <label className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={allSelected}
                            onChange={toggleAll}
                            className="rounded border-slate-300 text-guinda-700 focus:ring-guinda-600"
                        />
                        Todas
                    </label>

                    <div className="flex-1" />

                    {selectedIds.size > 0 && (
                        <button
                            type="button"
                            disabled={isResolving}
                            onClick={() => {
                                setResolveMode('selected');
                                setBulkOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest bg-guinda-700 text-white hover:bg-guinda-800 disabled:opacity-50"
                        >
                            <CheckCheck size={12} />
                            Atender ({selectedIds.size})
                        </button>
                    )}

                    <button
                        type="button"
                        disabled={isResolving}
                        onClick={() => {
                            setResolveMode('all');
                            setBulkOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest border border-slate-200 text-slate-600 hover:border-guinda-200 hover:text-guinda-700 hover:bg-guinda-50 disabled:opacity-50"
                    >
                        <CheckCheck size={12} />
                        Atender todas
                    </button>
                </div>

                {/* Altura fija en la lista → barra de scroll propia, sin romper gráficas */}
                <div className="custom-scrollbar max-h-[420px] h-[420px] overflow-y-auto overscroll-contain space-y-2.5 pr-2 [scrollbar-gutter:stable]">
                    {sortedAlerts.map((alert) => {
                        const checked = selectedIds.has(alert.alertId);
                        return (
                            <div
                                key={alert.alertId}
                                className={`group flex gap-2 p-3 rounded-xl bg-white border transition-all duration-200 shadow-sm hover:shadow-md relative overflow-hidden ${
                                    checked
                                        ? 'border-guinda-300 bg-guinda-50/40'
                                        : 'border-slate-100 hover:border-guinda-200 hover:bg-guinda-50/20'
                                }`}
                            >
                                <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleId(alert.alertId)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="mt-1 rounded border-slate-300 text-guinda-700 focus:ring-guinda-600 shrink-0"
                                    aria-label={`Seleccionar alerta ${alert.printer.name}`}
                                />

                                <button
                                    type="button"
                                    onClick={() => setSelectedAlert(alert)}
                                    className="flex-1 min-w-0 text-left"
                                >
                                    <div className="flex items-start justify-between gap-2 mb-1">
                                        <div className="flex flex-col min-w-0 pr-2">
                                            <span className="text-[11px] font-bold text-slate-800 uppercase tracking-tight line-clamp-2 break-words">
                                                {alert.printer.name}
                                            </span>
                                            <span className="text-[9px] font-semibold text-slate-400 uppercase tracking-widest line-clamp-1">
                                                {alert.printer.area}
                                            </span>
                                        </div>
                                        <div
                                            className={`shrink-0 w-6 h-6 rounded-lg border flex items-center justify-center shadow-sm ${getAlertColor(alert.type)}`}
                                        >
                                            {getAlertIcon(alert.type)}
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between mt-1">
                                        <span
                                            className={`text-[8px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded-md border ${getAlertColor(alert.type)}`}
                                        >
                                            {getAlertLabel(alert.type)}
                                        </span>
                                        <span className="text-[9px] font-bold text-guinda-600 uppercase tracking-widest flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                            Ver <ArrowRight size={10} />
                                        </span>
                                    </div>
                                </button>
                            </div>
                        );
                    })}
                </div>

                <div className="mt-3 pt-3 border-t border-slate-50 shrink-0">
                    <span className="text-[9px] font-medium text-slate-400 uppercase tracking-[0.1em] italic">
                        Desplázate en la lista · selección múltiple disponible
                    </span>
                </div>
            </DashboardCard>

            {selectedAlert && (
                <ConfirmActionModal
                    isOpen={!!selectedAlert}
                    onClose={() => setSelectedAlert(null)}
                    onConfirm={handleResolveOne}
                    title={getAlertLabel(selectedAlert.type)}
                    description={getAlertDescription(selectedAlert)}
                    confirmText="Marcar como atendida"
                    cancelText="Cerrar"
                    isExecuting={isResolving}
                />
            )}

            {bulkOpen && (
                <ConfirmActionModal
                    isOpen={bulkOpen}
                    onClose={() => setBulkOpen(false)}
                    onConfirm={handleResolveBulk}
                    title={
                        resolveMode === 'all'
                            ? 'Atender todas las alertas'
                            : 'Atender alertas seleccionadas'
                    }
                    description={
                        <p>
                            Se marcarán <strong>{bulkCount}</strong> alerta
                            {bulkCount === 1 ? '' : 's'} como atendida
                            {bulkCount === 1 ? '' : 's'}. Esta acción no deshace
                            automáticamente el problema físico (tóner/equipo); solo
                            limpia el panel de atención.
                        </p>
                    }
                    confirmText={
                        bulkCount === 1
                            ? 'Marcar como atendida'
                            : `Atender ${bulkCount}`
                    }
                    cancelText="Cancelar"
                    isExecuting={isResolving}
                />
            )}
        </>
    );
};
