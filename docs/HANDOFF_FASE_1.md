# Handoff Operativo — Fase 1 (Blindaje Multi-Unidad Nacional)

> **Estado histórico + cierre:** La Fase 1 (y Fases 2–4) ya están en `main` (PR #1, 18 dic 2026). Este documento se conserva como bitácora de traspaso.  
> Servidor Linux: `/var/www/smiab` · SAI: `/opt/lampp/htdocs/sai`. Auth actual: [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md).

**Propósito original:** Arrancar la Fase 1 con contexto, rutas de código e invariantes de Oaxaca.

---

## 1. Estado al Cierre de Fase 0 → hoy en `main`

| Componente | Estado | Referencia |
|------------|--------|------------|
| **Repositorio** | `main` incluye Fases 0–4; rollback `backup/pre-nacional-paper-control-2026-12-18` → `2a0ba17` | `/var/www/smiab` |
| **Punto de retroceso** | Tag `backup/pre-nacional-paper-control-2026-12-18` | `git checkout backup/pre-nacional-paper-control-2026-12-18` |
| **Supabase `sai`** | Flota Occidente + satélite `print_control_*` aplicados | [ARQUITECTURA.md](./ARQUITECTURA.md) |
| **Multi-unidad código** | `resolveAuthorizedUnits`, selector Navbar, tests multi-unidad — **hecho** | `UsersService`, `Navbar.tsx` |
| **unit_technicians Colima** | Alta `(unit_id=6, employee_id=366)` prevista en Fase 1 / migración — verificar en BD si hace falta | `public.unit_technicians` |
| **Docs** | Suite actualizada (INDEX, OVERVIEW, AUTH_SAI_ROLES, …) | [INDEX.md](./INDEX.md) |

---

## 2. Alcance Exacto de Fase 1 (Blindaje Multi-Unidad Nacional)

**Regla de oro:** Antes de construir módulos de papel o Job Accounting (Fases 2–4), la Fase 1 blinda `SMIAB` para operar a nivel nacional **sin romper ni alterar el comportamiento actual de Oaxaca (`10.101.21.24`)**.

### Mapa de tareas (`P1-T1` a `P1-T6`) y archivos exactos a intervenir

| ID | Tarea | Archivos exactos en `SMIAB` | Criterio de aceptación (TDD) |
|----|-------|-----------------------------|------------------------------|
| **P1-T1** | **Acotar barrido SNMP por unidad (`SNMP_UNIT_IDS`) + desactivar sobrescritura silenciosa de `assets`** | `bienestar-printers-backend/src/modules/snmp/snmp.service.ts` (`executeSweep`, `syncAssetFromSnmp`), `.env.example` | Si `SNMP_UNIT_IDS=4,6`, `executeSweep` solo consulta `unit_id IN (4,6)`; si está vacío/omitido barre todas las unidades en BD (legado; en producción declarar explícito, ej. `SNMP_UNIT_IDS=1` en Oaxaca). `syncAssetFromSnmp` no sobrescribe `assets.marca/modelo/serie` salvo `SNMP_ALLOW_ASSET_OVERWRITE=true`. Particionar `sweepState` por `unit_id`. |
| **P1-T2** | **Excluir `assets.estado = 'BAJA'` y filtrar `asset_assignments.is_current = true`** | `src/modules/printers/entities/asset.entity.ts`, `asset-assignment.entity.ts`, `printers.repository.ts`, `printers.service.ts`, `printers-stats.service.ts`, `snmp.service.ts`, `reports-excel.service.ts`, `toners.repository.ts` | El equipo retirado `asset_id=810` (`10.101.14.99`, `estado='BAJA'`) jamás entra en barridos SNMP, KPIs, alertas ni Excel; sus históricos (`printer_monthly_stats`, `printer_status_logs`) permanecen intactos. Resguardante siempre toma `is_current = true`. |
| **P1-T3** | **Proteger deltas mensuales ante cambio de equipo/reset de contador** | `src/modules/snmp/snmp.service.ts` (`607-609`), `src/modules/printers/services/printers-stats.service.ts` | Cuando `currentTotal < lastReading` (ej. reemplazo Lexmark ~250k págs → Kyocera nueva ~0 págs en el mismo `asset_id`), registrar el consumo post-reemplazo (`currentTotal`) en lugar de truncar el delta a `0`. |
| **P1-T4** | **Autorización multi-unidad (`Jalisco + Colima`) y fix `areaId` → `unitIds`** | `src/modules/printers/printers.controller.ts` (`369-465`), `src/modules/printers/services/printers-access.service.ts`, `src/modules/printers/services/printers-excel.service.ts` (`123-129`), `src/modules/auth/*` | Un usuario técnico asignado en `unit_technicians` a múltiples unidades (`unit_id=4` y `unit_id=6`) puede consultar y operar ambas; `printers.controller.ts` deja de pasar `user.areaId` donde corresponde `unitIds`; `processExcelHistory` filtra IPs por `unit_id` para evitar colisiones entre regiones. |
| **P1-T5** | **Alta en `sai.unit_technicians` para Colima (`unit_id=6`)** | Supabase `sai` (`public.unit_technicians`) — *Riesgo Alto (item 1): verificar esquema y FK antes de insertar* | Insertar `(unit_id = 6, employee_id = 366, is_active = true)` para vincular oficialmente Colima al Enlace Informático de Jalisco (`lgutierrez`). Verificar que `unit_id=1` (Oaxaca) permanece intacto. |
| **P1-T6** | **Selector de Unidad Operativa en Frontend (cuando el usuario tiene >1 unidad)** | `bienestar-printers-frontend/src/components/layout/Navbar.tsx`, `MainLayout.tsx`, `src/services/api.ts` | Usuarios con 1 sola U.O. (Oaxaca) no ven cambios disruptivos; usuarios con 2+ U.O. (Jalisco + Colima o `super_admin`) pueden filtrar por U.O. o ver vista consolidada de su administración. |

---

## 3. Comandos de Verificación Local

```powershell
# Backend (Jest)
cd C:\Users\PC\Downloads\DESARROLLOS\automatizaciones_multifuncionales-impresoras\control_impresiones_kyocera\SMIAB\bienestar-printers-backend
npm test

# Frontend (Vitest)
cd C:\Users\PC\Downloads\DESARROLLOS\automatizaciones_multifuncionales-impresoras\control_impresiones_kyocera\SMIAB\bienestar-printers-frontend
npm test
```

### Invariantes no negociables para validar antes de cerrar Fase 1
1. `main` sigue en `2a0ba17`; todo commit vive en `feat/national-paper-control-and-audit` bajo Conventional Commits (sin `Co-Authored-By`).
2. En el servidor de Oaxaca declarar `SNMP_UNIT_IDS=1` (si se omite, el barrido toma todas las unidades en BD; el legado sin filtro solo es seguro en instancias de una sola U.O.).
3. Ningún cambio toca `public.inventario_maestro`, `public.tramites_cuentas` ni `bitacora_informatica.*`.
4. Cero secretos o archivos `.env` rastreados por Git (`git status` limpio).

---

## 4. Prompt Listo para Copiar y Pegar en la Nueva Sesión

> **Instrucción sugerida para iniciar la siguiente sesión:**
>
> *"Vamos a ejecutar la **Fase 1 (Blindaje Multi-Unidad Nacional)** de SMIAB. Lee primero `C:\Users\PC\Downloads\DESARROLLOS\automatizaciones_multifuncionales-impresoras\control_impresiones_kyocera\SMIAB\docs\HANDOFF_FASE_1.md`, `CONSTITUTION.md` y `ADRs/ADR-002-multi-unit-national-isolation-and-oaxaca-protection.md`. Trabajamos sobre la rama `feat/national-paper-control-and-audit` en `SMIAB` (sin tocar `main`, protegiendo Oaxaca). Arranca revisando el entorno de tests de `bienestar-printers-backend` y ejecutando `P1-T1` a `P1-T6` con TDD (RED → GREEN), verificación completa y commits limpios."*
