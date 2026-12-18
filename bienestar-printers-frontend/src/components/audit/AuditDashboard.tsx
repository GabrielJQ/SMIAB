"use client";

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  ShieldCheck,
  Users,
  Play,
  Mail,
  CheckCircle,
  XCircle,
  Info,
} from 'lucide-react';
import { DashboardCard } from '@/components/ui/DashboardCard';
import { cn } from '@/lib/utils';
import {
  getAuditAlerts,
  getUserCounters,
  runAuditEvaluation,
  dispatchBiweeklyAudit,
  reviewAuditAlert,
  type AuditAlertItem,
} from '@/services/auditService';

const SEVERITY_BADGES: Record<AuditAlertItem['severity'], string> = {
  HIGH: 'bg-red-50 text-red-700 border-red-200',
  MEDIUM: 'bg-amber-50 text-amber-800 border-amber-200',
  INFO: 'bg-sky-50 text-sky-700 border-sky-200',
  OPERATIONAL: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const AuditDashboard: React.FC = () => {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'alerts' | 'users'>('alerts');
  const [statusFilter, setStatusFilter] = useState<string>('OPEN');

  const { data: alerts, isLoading: isAlertsLoading } = useQuery({
    queryKey: ['audit', 'alerts', statusFilter],
    queryFn: () => getAuditAlerts(statusFilter),
  });

  const { data: counters, isLoading: isCountersLoading } = useQuery({
    queryKey: ['kyocera-accounting', 'counters'],
    queryFn: getUserCounters,
    enabled: activeTab === 'users',
  });

  const runMutation = useMutation({
    mutationFn: runAuditEvaluation,
    onSuccess: (res) => {
      toast.success(`Auditoría ejecutada: ${res.created} alerta(s) nueva(s)`);
      queryClient.invalidateQueries({ queryKey: ['audit'] });
    },
    onError: () => toast.error('No se pudo ejecutar el motor de auditoría'),
  });

  const dispatchMutation = useMutation({
    mutationFn: dispatchBiweeklyAudit,
    onSuccess: (res) => {
      toast.success(
        res.dryRun
          ? `Reporte bisemanal preparado en DRY_RUN (${res.dispatches?.length || 0} destinatario(s))`
          : `Reporte bisemanal enviado (${res.dispatches?.length || 0} destinatario(s))`,
      );
    },
    onError: () => toast.error('Error al generar reporte bisemanal'),
  });

  const reviewMutation = useMutation({
    mutationFn: ({
      id,
      status,
      notes,
    }: {
      id: string;
      status: 'REVIEWED' | 'DISMISSED';
      notes: string;
    }) => reviewAuditAlert(id, status, notes),
    onSuccess: () => {
      toast.success('Resolución humana registrada');
      queryClient.invalidateQueries({ queryKey: ['audit'] });
    },
    onError: () => toast.error('No se pudo actualizar la alerta'),
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto w-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Auditoría Preventiva e Impresiones por Expediente
          </h1>
          <p className="text-sm text-slate-500">
            Reglas explicables AUD-01 a AUD-07, reporte bisemanal por Unidad Operativa y trazabilidad Kyocera Job Accounting.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => runMutation.mutate()}
            disabled={runMutation.isPending}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-guinda-700 text-white hover:bg-guinda-800"
          >
            <Play className="w-4 h-4" />
            Ejecutar reglas AUD-01..07
          </button>
          <button
            type="button"
            onClick={() => dispatchMutation.mutate()}
            disabled={dispatchMutation.isPending}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <Mail className="w-4 h-4" />
            Reporte bisemanal
          </button>
        </div>
      </div>

      <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-sky-50/80 border border-sky-200 text-xs text-sky-900">
        <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
        <p>
          <strong>Principio de gobernanza (Constitución P5 y P6):</strong> Todas las alertas son insumos preventivos para revisión humana del Enlace Informático, sin sanciones automáticas ni captura/OCR del contenido de documentos.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit border border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('alerts')}
            className={cn(
              'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors',
              activeTab === 'alerts'
                ? 'bg-white text-guinda-800 shadow-sm'
                : 'text-slate-500 hover:text-slate-700',
            )}
          >
            <ShieldCheck className="w-4 h-4" />
            Bandeja de alertas
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={cn(
              'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors',
              activeTab === 'users'
                ? 'bg-white text-guinda-800 shadow-sm'
                : 'text-slate-500 hover:text-slate-700',
            )}
          >
            <Users className="w-4 h-4" />
            Consumo por expediente
          </button>
        </div>

        {activeTab === 'alerts' && (
          <select
            aria-label="Filtrar estado de alertas"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700"
          >
            <option value="OPEN">Abiertas</option>
            <option value="REVIEWED">Revisadas</option>
            <option value="DISMISSED">Descartadas</option>
            <option value="ALL">Todas</option>
          </select>
        )}
      </div>

      {activeTab === 'alerts' ? (
        <DashboardCard minHeight="min-h-[300px]">
          {isAlertsLoading ? (
            <p className="text-sm text-slate-500">Cargando alertas...</p>
          ) : (alerts || []).length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Sin alertas registradas para este filtro.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {(alerts || []).map((alert) => (
                <div
                  key={alert.id}
                  className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex px-2 py-0.5 rounded text-xs font-semibold border',
                          SEVERITY_BADGES[alert.severity],
                        )}
                      >
                        {alert.ruleCode} · {alert.severity}
                      </span>
                      {alert.expediente && (
                        <span className="text-xs font-mono text-slate-600">
                          Exp. {alert.expediente}
                        </span>
                      )}
                      {alert.assetId && (
                        <span className="text-xs text-slate-500">
                          Asset #{alert.assetId}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-800">{alert.summary}</p>
                    {alert.reviewedBy && (
                      <p className="text-xs text-slate-500">
                        Resuelta por {alert.reviewedBy}
                        {alert.resolutionNotes ? ` — ${alert.resolutionNotes}` : ''}
                      </p>
                    )}
                  </div>

                  {alert.status === 'OPEN' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          reviewMutation.mutate({
                            id: alert.id,
                            status: 'REVIEWED',
                            notes: 'Revisada por Enlace Informático',
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        Marcar revisada
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          reviewMutation.mutate({
                            id: alert.id,
                            status: 'DISMISSED',
                            notes: 'Descartada tras verificación',
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Descartar
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </DashboardCard>
      ) : (
        <DashboardCard minHeight="min-h-[300px]">
          {isCountersLoading ? (
            <p className="text-sm text-slate-500">Cargando contadores por expediente...</p>
          ) : (counters || []).length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Aún no hay contadores sincronizados por expediente en esta unidad.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2 pr-4">Expediente</th>
                    <th className="py-2 pr-4">Cuenta / Nombre</th>
                    <th className="py-2 pr-4">Asset</th>
                    <th className="py-2 pr-4">Impresiones</th>
                    <th className="py-2 pr-4">Copias</th>
                    <th className="py-2 pr-4">Total</th>
                    <th className="py-2">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(counters || []).map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-slate-800">
                        {c.expediente}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span className="font-medium text-slate-800">
                          {c.accountName || `Exp ${c.expediente}`}
                        </span>
                        {c.isVisitor && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 text-[11px] font-medium border border-amber-200">
                            VISITANTE
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-500">#{c.assetId}</td>
                      <td className="py-2.5 pr-4 tabular-nums">{Number(c.printPages).toLocaleString('es-MX')}</td>
                      <td className="py-2.5 pr-4 tabular-nums">{Number(c.copyPages).toLocaleString('es-MX')}</td>
                      <td className="py-2.5 pr-4 font-semibold tabular-nums">
                        {Number(c.totalPages).toLocaleString('es-MX')}
                      </td>
                      <td className="py-2.5 text-xs">
                        {c.isActive ? (
                          <span className="text-emerald-700 font-medium">Activa</span>
                        ) : (
                          <span className="text-slate-400">Baja</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DashboardCard>
      )}
    </div>
  );
};
