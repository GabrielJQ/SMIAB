"use client";

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  Package,
  RefreshCw,
  FileDown,
  Send,
  PlusCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
} from 'lucide-react';
import { DashboardCard } from '@/components/ui/DashboardCard';
import { cn } from '@/lib/utils';
import {
  getPaperOverview,
  getSitMonthlyConsolidation,
  createPaperBatch,
  createPaperDelivery,
  updateDeliveryWaste,
  reconcileOpenDeliveries,
  dispatchDeliveryPdf,
  downloadDeliveryPdf,
  dispatchSitMonthly,
  type ReconciliationStatus,
} from '@/services/paperControlService';

const STATUS_BADGES: Record<ReconciliationStatus, { label: string; className: string }> = {
  OK: {
    label: 'Cuadra (OK)',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  REORDER_SOON: {
    label: 'Reabasto pronto',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  EARLY_REQUEST_MISMATCH: {
    label: 'No cuadra (AUD-07)',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
  UNTRACKED_SURPLUS: {
    label: 'Excedente sin registro',
    className: 'bg-orange-50 text-orange-800 border-orange-200',
  },
};

export const PaperControlDashboard: React.FC = () => {
  const queryClient = useQueryClient();
  const now = new Date();
  const [activeTab, setActiveTab] = useState<'fleet' | 'sit'>('fleet');
  const [showBatchForm, setShowBatchForm] = useState(false);
  const [boxesReceived, setBoxesReceived] = useState(20);
  const [receiptReference, setReceiptReference] = useState('');
  const [sitYear, setSitYear] = useState(now.getFullYear());
  const [sitMonth, setSitMonth] = useState(now.getMonth() + 1);

  const { data: overview, isLoading } = useQuery({
    queryKey: ['paper-control', 'overview'],
    queryFn: getPaperOverview,
  });

  const { data: sitRows, isLoading: isSitLoading } = useQuery({
    queryKey: ['official-docs', 'sit-monthly', sitYear, sitMonth],
    queryFn: () => getSitMonthlyConsolidation(sitYear, sitMonth),
    enabled: activeTab === 'sit',
  });

  const batchMutation = useMutation({
    mutationFn: () => createPaperBatch({ boxesReceived, receiptReference }),
    onSuccess: () => {
      toast.success('Remesa registrada correctamente');
      setShowBatchForm(false);
      setReceiptReference('');
      queryClient.invalidateQueries({ queryKey: ['paper-control'] });
    },
    onError: () => toast.error('No se pudo registrar la remesa'),
  });

  const deliveryMutation = useMutation({
    mutationFn: (assetId: string) =>
      createPaperDelivery({ assetId, boxesDelivered: 1 }),
    onSuccess: () => {
      toast.success('Entrega de 1 caja (5,000 hojas) registrada');
      queryClient.invalidateQueries({ queryKey: ['paper-control'] });
    },
    onError: () => toast.error('No se pudo registrar la entrega'),
  });

  const wasteMutation = useMutation({
    mutationFn: ({ deliveryId, waste }: { deliveryId: string; waste: number }) =>
      updateDeliveryWaste(deliveryId, waste),
    onSuccess: () => {
      toast.success('Merma actualizada y conciliación recalculada');
      queryClient.invalidateQueries({ queryKey: ['paper-control'] });
    },
    onError: () => toast.error('No se pudo actualizar la merma'),
  });

  const reconcileMutation = useMutation({
    mutationFn: reconcileOpenDeliveries,
    onSuccess: (res) => {
      toast.success(`Conciliación actualizada (${res.reconciled} cajas revisadas)`);
      queryClient.invalidateQueries({ queryKey: ['paper-control'] });
    },
  });

  const dispatchPdfMutation = useMutation({
    mutationFn: (deliveryId: string) => dispatchDeliveryPdf(deliveryId),
    onSuccess: (res) => {
      const mode = res.dryRun ? 'DRY_RUN (simulación segura)' : 'ENVIADO';
      toast.success(`Formato APB 2026: ${mode} | SHA-256: ${(res.pdfSha256 || '').slice(0, 10)}...`);
    },
    onError: () => toast.error('Error al despachar formato APB 2026'),
  });

  const dispatchSitMutation = useMutation({
    mutationFn: () => dispatchSitMonthly(sitYear, sitMonth),
    onSuccess: (res) => {
      toast.success(
        res.dryRun
          ? 'Consolidado SIT generado en modo DRY_RUN (sin envío real)'
          : 'Consolidado SIT enviado correctamente',
      );
    },
    onError: () => toast.error('Error al despachar consolidado SIT'),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[360px]">
        <div className="w-10 h-10 border-4 border-slate-100 border-t-guinda-700 rounded-full animate-spin" />
      </div>
    );
  }

  const summary = overview?.summary;
  const mismatchCount =
    (summary?.counts.EARLY_REQUEST_MISMATCH || 0) +
    (summary?.counts.UNTRACKED_SURPLUS || 0);

  return (
    <div className="space-y-6 max-w-7xl mx-auto w-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Control de Papel Bond y Formatos APB 2026
          </h1>
          <p className="text-sm text-slate-500">
            Conciliación de cajas (5,000 hojas) contra telemetría SNMP, bandejas PF-1100 y consolidado SIT.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBatchForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-guinda-700 text-white hover:bg-guinda-800 transition-colors"
          >
            <PlusCircle className="w-4 h-4" />
            Registrar remesa
          </button>
          <button
            type="button"
            onClick={() => reconcileMutation.mutate()}
            disabled={reconcileMutation.isPending}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={cn('w-4 h-4', reconcileMutation.isPending && 'animate-spin')} />
            Recalcular conciliación
          </button>
        </div>
      </div>

      {showBatchForm && (
        <DashboardCard minHeight="min-h-0" className="bg-slate-50/70">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Cajas recibidas (Industrias Sandoval)
              </label>
              <input
                type="number"
                min={1}
                value={boxesReceived}
                onChange={(e) => setBoxesReceived(Number(e.target.value))}
                className="w-36 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Referencia / Remisión
              </label>
              <input
                type="text"
                placeholder="Ej. REM-2026-12-001"
                value={receiptReference}
                onChange={(e) => setReceiptReference(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => batchMutation.mutate()}
              disabled={batchMutation.isPending}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-guinda-700 text-white hover:bg-guinda-800"
            >
              Guardar remesa
            </button>
          </div>
        </DashboardCard>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <DashboardCard minHeight="min-h-0" className="p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Stock en almacén</span>
            <Package className="w-4 h-4 text-guinda-700" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {summary?.stock.boxesRemainingTotal ?? 0} cajas
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {((summary?.stock.boxesRemainingTotal ?? 0) * 5000).toLocaleString('es-MX')} hojas disponibles
          </p>
        </DashboardCard>

        <DashboardCard minHeight="min-h-0" className="p-4">
          <div className="flex items-center justify-between text-emerald-700 text-xs font-medium">
            <span>Cuadran (OK)</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {summary?.counts.OK ?? 0}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Remanente &gt; 20%</p>
        </DashboardCard>

        <DashboardCard minHeight="min-h-0" className="p-4">
          <div className="flex items-center justify-between text-amber-700 text-xs font-medium">
            <span>Reabasto pronto</span>
            <Clock className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {summary?.counts.REORDER_SOON ?? 0}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Remanente &lt;= 1,000 hojas</p>
        </DashboardCard>

        <DashboardCard minHeight="min-h-0" className="p-4">
          <div className="flex items-center justify-between text-red-700 text-xs font-medium">
            <span>No cuadran (AUD-07)</span>
            <AlertTriangle className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {mismatchCount}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Requieren revisión humana</p>
        </DashboardCard>
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit border border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('fleet')}
          className={cn(
            'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors',
            activeTab === 'fleet'
              ? 'bg-white text-guinda-800 shadow-sm'
              : 'text-slate-500 hover:text-slate-700',
          )}
        >
          <Package className="w-4 h-4" />
          Semáforo por equipo
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('sit')}
          className={cn(
            'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors',
            activeTab === 'sit'
              ? 'bg-white text-guinda-800 shadow-sm'
              : 'text-slate-500 hover:text-slate-700',
          )}
        >
          <FileSpreadsheet className="w-4 h-4" />
          Consolidado SIT (Oficio 553/2026)
        </button>
      </div>

      {activeTab === 'fleet' ? (
        <DashboardCard minHeight="min-h-[320px]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-3 pr-4">Equipo / Sede</th>
                  <th className="py-3 pr-4">Bandeja PF-1100</th>
                  <th className="py-3 pr-4">Resguardante</th>
                  <th className="py-3 pr-4">Conciliación Caja</th>
                  <th className="py-3 pr-4">Estado</th>
                  <th className="py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(overview?.items || []).map((item) => {
                  const rec = item.openDelivery?.reconciliation;
                  const badge = rec ? STATUS_BADGES[rec.status] : null;
                  return (
                    <tr key={item.assetId} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-slate-900">{item.printerName}</div>
                        <div className="text-xs text-slate-500">
                          {item.unitName} · {item.departmentName || 'Sin área'} · {item.ipAddress}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {item.accessory ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                            {item.accessory.serialNumber}
                            {item.accessory.partida ? ` (P.${item.accessory.partida})` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">Sin registro</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {item.responsible ? (
                          <>
                            <div className="font-medium text-slate-800">{item.responsible.name}</div>
                            <div className="text-slate-500">
                              Exp. {item.responsible.expediente || 'N/D'}
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-400">Sin resguardante vigente</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs tabular-nums">
                        {rec ? (
                          <div>
                            <div>
                              Consumidas: <strong>{rec.sheetsConsumed.toLocaleString('es-MX')}</strong> · Merma: {rec.wasteSheetsReported}
                            </div>
                            <div className="text-slate-500">
                              Remanente est.: <strong>{rec.estimatedRemaining.toLocaleString('es-MX')}</strong> / {rec.sheetsDelivered.toLocaleString('es-MX')}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Sin caja abierta</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {badge ? (
                          <span className={cn('inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium border', badge.className)}>
                            {badge.label}
                          </span>
                        ) : (
                          <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                            Sin entrega
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => deliveryMutation.mutate(item.assetId)}
                            className="px-2.5 py-1 rounded-md text-xs font-medium bg-guinda-50 text-guinda-800 hover:bg-guinda-100"
                          >
                            + 1 Caja
                          </button>
                          {item.openDelivery && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  const raw = window.prompt('Hojas de merma declaradas:', String(item.openDelivery?.wasteSheetsReported || 0));
                                  if (raw !== null && !Number.isNaN(Number(raw))) {
                                    wasteMutation.mutate({
                                      deliveryId: item.openDelivery!.id,
                                      waste: Math.max(0, parseInt(raw, 10)),
                                    });
                                  }
                                }}
                                className="px-2 py-1 rounded-md text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-50"
                              >
                                Merma
                              </button>
                              <button
                                type="button"
                                onClick={() => downloadDeliveryPdf(item.openDelivery!.id)}
                                title="Descargar PDF APB 2026"
                                className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                              >
                                <FileDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => dispatchPdfMutation.mutate(item.openDelivery!.id)}
                                title="Despachar a Mesa de Servicio (DRY_RUN)"
                                className="p-1.5 rounded-md border border-guinda-200 text-guinda-700 hover:bg-guinda-50"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </DashboardCard>
      ) : (
        <DashboardCard minHeight="min-h-[280px]">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={sitYear}
                onChange={(e) => setSitYear(Number(e.target.value))}
                className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <select
                value={sitMonth}
                onChange={(e) => setSitMonth(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    Mes {m}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => dispatchSitMutation.mutate()}
              disabled={dispatchSitMutation.isPending}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-guinda-700 text-white hover:bg-guinda-800"
            >
              <Send className="w-4 h-4" />
              Despachar consolidado SIT
            </button>
          </div>

          {isSitLoading ? (
            <p className="text-sm text-slate-500">Calculando consolidado...</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2 pr-4">Unidad Operativa</th>
                    <th className="py-2 pr-4">Equipos activos</th>
                    <th className="py-2 pr-4">Cajas entregadas</th>
                    <th className="py-2 pr-4">Consumo SNMP</th>
                    <th className="py-2 pr-4">Factor estacional</th>
                    <th className="py-2">Requerimiento sugerido</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(sitRows || []).map((row) => (
                    <tr key={row.unitId}>
                      <td className="py-3 pr-4 font-semibold text-slate-900">{row.unitName}</td>
                      <td className="py-3 pr-4 tabular-nums">{row.activePrintersCount}</td>
                      <td className="py-3 pr-4 tabular-nums">{row.boxesDelivered}</td>
                      <td className="py-3 pr-4 tabular-nums">
                        {row.sheetsConsumed.toLocaleString('es-MX')} hojas
                      </td>
                      <td className="py-3 pr-4 tabular-nums">x{row.seasonalFactor}</td>
                      <td className="py-3 font-bold text-guinda-800 tabular-nums">
                        {row.recommendedBoxesNextMonth} caja(s)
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
