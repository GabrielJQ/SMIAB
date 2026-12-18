# Roadmap Nacional — Evolución de SMIAB

**Estado dic 2026:** Fases 0–4 integradas en `main` vía PR #1 (`Merge … feat/national-paper-control-and-audit`).  
**Rollback:** tag `backup/pre-nacional-paper-control-2026-12-18` → `2a0ba17`.  
**Hotfix arranque:** `933ebd3` (TypeORM `Employee.expediente` / `status` como `varchar`).

Pendiente operativo (no bloquea código): habilitar `*_DRY_RUN=false` cuando se autorice correo/CCRX real; declarar `SNMP_UNIT_IDS` por servidor; piloto Job Accounting en sitio.

```mermaid
flowchart LR
    F0["Fase 0: Docs + SAI (DONE)"] --> F1["Fase 1: Blindaje multi-unidad (DONE)"]
    F1 --> F2["Fase 2: Papel + PDF APB (DONE en main)"]
    F2 --> F3["Fase 3: Job Accounting (DONE en main / piloto sitio)"]
    F3 --> F4["Fase 4: Auditoría + UI (DONE en main)"]
```

---

## Fase 0 — Fundación, Saneamiento de `sai` y Gobernanza Unificada *(COMPLETADA — 18 dic 2026)*

- [x] Actualización atómica en `sai` de las 17 `Kyocera ECOSYS MA4000wifx` de Occidente (Jalisco + Colima), amarre de bandejas `PF-1100`, baja ordenada de `10.101.14.99` (`asset_id = 810`) y saneamiento de personal (verificado `PASS 5/5`).
- [x] Auditoría completa del monorepo productivo `SMIAB` y detección de los 4 riesgos críticos multi-unidad.
- [x] Creación de etiqueta de respaldo `backup/pre-nacional-paper-control-2026-12-18` y rama de trabajo `feat/national-paper-control-and-audit` (sin tocar `main`).
- [x] Unificación y homologación documental dentro de `SMIAB/docs/` (`INDEX`, `CONSTITUTION`, `PRD`, `ARQUITECTURA`, `ADR-001` a `ADR-006`, `ROADMAP`).

---

## Fase 1 — Blindaje Multi-Unidad Nacional y Protección de Oaxaca *(COMPLETADA — 18 dic 2026)*

**Objetivo:** Eliminar los 4 riesgos detectados en `SMIAB` antes de activar nuevos módulos o desplegar en Jalisco/Colima y otras Unidades Operativas.

### Entregables
1. **Filtro `SNMP_UNIT_IDS` en `SnmpService`:** limitar el barrido SNMP automático (`onModuleInit` y cron 09:00 MX) a las Unidades Operativas configuradas en el servidor (ej. Oaxaca `1`, Occidente `4,6`; si no se define, barre todas las unidades en BD — legado; en producción declarar explícito). Desactivar la sobrescritura silenciosa de `assets.marca/modelo/serie` cuando no haya coincidencia de unidad.
2. **Filtro global `assets.estado <> 'BAJA'` y `asset_assignments.is_current = true`:** excluir equipos retirados (`10.101.14.99`) de barridos, KPIs, alertas y Excel, y garantizar que los correos tomen siempre al resguardante vigente.
3. **Detección segura de reemplazo/reset de contador:** evitar que un cambio de hardware (Lexmark → Kyocera en el mismo `asset_id`) pierda las páginas impresas del mes al truncar el delta negativo a `0`.
4. **Acceso multi-unidad y corrección de bugs detectados:**
   - Corregir `user.areaId` → `user.unitId` en `printers.controller.ts` (`:id/*`).
   - Permitir acceso a todas las unidades asignadas al técnico en `unit_technicians` (incluyendo alta de `unit_id = 6 Colima` → `employee_id = 366` en `sai`) + selector de Unidad Operativa en el frontend cuando el usuario administra más de una U.O.
   - Filtrar `processExcelHistory` por `unit_id` para prevenir colisiones de IP privada entre unidades.
5. **Criterio de salida:** Suite Jest + Vitest 100% verde con pruebas unitarias específicas para cada uno de los 5 puntos; Oaxaca sin regresiones.

---

## Fase 2 — Esquema Satélite, Conciliación de Cajas (5,000 Hojas) y PDF Oficial APB 2026 *(COMPLETADA EN `main` — 18 dic 2026)*

**Objetivo:** Controlar la entrega de **1 caja por almacén/equipo**, detectar automáticamente si el consumo **cuadra** contra el contador real SNMP y automatizar el PDF oficial APB 2026 + despacho a Mesa de Servicio y consolidado SIT.

### Entregables
1. Migración SQL versionada en `sai`:
   - `print_control_accessories` (amarre estructural `asset_id` ↔ `PF-1100` `VFD57H...` + partida, poblada con los 17 equipos de Occidente).
   - `print_control_paper_batches` y `print_control_paper_deliveries` (cajas entregadas, contador inicial automático, merma declarada, estado de conciliación `OK` / `REORDER_SOON` / `EARLY_REQUEST_MISMATCH` / `UNTRACKED_SURPLUS`).
   - `print_control_dispatch_log` (evidencia de envíos, `SHA-256`, `message_id`, clave de idempotencia).
   - Alta de `(unit_id = 6 Colima, employee_id = 366)` en `unit_technicians`.
2. `PaperControlModule` (NestJS): cálculo automático de conciliación tras cada barrido SNMP y endpoints REST para registrar entregas/mermas y consultar el semáforo de cuadre.
3. `OfficialDocsModule` (NestJS, reutilizando Puppeteer `p-limit(1)` + Nodemailer):
   - Generador del PDF oficial APB 2026 de 2 páginas (formato + estadística del equipo).
   - Despacho con `DRY_RUN=true` por defecto hacia `MESA DE SERVICIO ALIMENTACION BIENESTAR <mesadeservicio@alimentacionbienestar.gob.mx>` con CC dinámico (Informático(s) U.O. + Subgerente Operaciones + Responsable del sitio).
   - Consolidado mensual + proyección de cajas (con factor estacional dic–ene) para SIT (`lcalderond`, `aortizm`) días 1–5 hábiles.
4. **Criterio de salida:** PDF validado visualmente contra el formato oficial 2026; conciliación probada con casos `OK`, `REORDER_SOON`, `EARLY_REQUEST_MISMATCH` y `UNTRACKED_SURPLUS`; piloto verificado en `DRY_RUN` antes de habilitar envío real.

---

## Fase 3 — `KyoceraAccountingModule` y Piloto de Job Accounting por `expediente` *(CÓDIGO EN `main` — PILOTO EN SITIO PENDIENTE DE ACTIVACIÓN)*

**Objetivo:** Portar a NestJS la comunicación segura hacia Kyocera Command Center RX y desplegar trazabilidad por `expediente` respetando el límite de 100 cuentas locales por equipo.

### Entregables
1. Sondeo *read-only* en vivo contra una `ECOSYS MA4000wifx` piloto para confirmar rutas CGI exactas de *Job Accounting* y *Job Log*.
2. `KyoceraAccountingModule` (TypeScript): cliente HTTPS con warm-up, CSRF, retry/pacing para `KM-MFP-http/V0.0.1`, **mutex exclusivo por IP** y `authLogout` garantizado en `finally`.
3. Aprovisionamiento segmentado por sede/departamento desde `sai.employees` (`status = 'Activo'`, `<= 40` cuentas por equipo) + 1 cuenta `VISITANTE_CONTROLADO` con cuota baja + baja automática cuando un empleado pasa a `status = 'Baja'`.
4. Tablas satélite `print_control_job_logs` y `print_control_user_counters`.
5. Piloto de 2 semanas en 1 oficina + 1 almacén rural con guía de 1 página para configurar el `Account ID` en el driver Windows.
6. **Criterio de salida:** `>= 95%` de hojas atribuidas a `expediente` en equipos piloto; `0` bloqueos de sesión Admin.

---

## Fase 4 — Motor de Auditoría Bisemanal por U.O. y Panel Web Nacional *(COMPLETADA EN `main` — 18 dic 2026)*

**Objetivo:** Cerrar el ciclo de control interno con alertas bisemanales enviadas al/los informáticos de cada Unidad Operativa y visibilidad unificada en el frontend Next.js.

### Entregables
1. Tabla `print_control_audit_alerts` y `AuditModule` con reglas explicables `AUD-01` a `AUD-07` (incluyendo descuadre de caja de papel).
2. Cron bisemanal (**martes 08:30 y viernes 14:30** hora Centro) que agrupa alertas por Unidad Operativa, resuelve destinatarios dinámicamente desde `unit_technicians` + `users (role = 'admin')` y despacha el concentrado vía `diconsaparsmart@gmail.com` (o SMTP configurado).
3. Nuevas vistas en `bienestar-printers-frontend` (Next.js 16):
   - **Control de Papel y Cajas:** semáforo de cuadre por almacén/equipo, registro de entrega de caja, descarga/envío de PDF APB 2026 y reporte mensual SIT.
   - **Auditoría e Impresiones por Usuario:** consumo por `expediente`, bandeja de alertas bisemanales y trazabilidad de resolución humana.
4. **Criterio de salida:** 2 ciclos bisemanales entregados correctamente por Unidad Operativa (ej. Occidente a `lgutierrez`, Valles Centrales a `farmengol` + `lbarroso`) y PR final listo para revisión e integración nacional.
