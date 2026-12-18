# ADR-002: Aislamiento Multi-Unidad Nacional, Protección de Oaxaca y Corrección de Deuda Técnica Crítica

- **Estado:** Aceptado (18 dic 2026)
- **Ámbito:** `bienestar-printers-backend` (`SnmpModule`, `PrintersModule`, `AuthModule`) y `bienestar-printers-frontend`

---

## 1. Contexto

La auditoría del código productivo de `SMIAB` (`main`, commit `2a0ba17`) reveló **5 acoplamientos críticos de instancia única** que representan riesgo inmediato al incorporar nuevas Unidades Operativas (como Jalisco `unit_id = 4` y Colima `unit_id = 6`) junto a la operación vigente de Oaxaca (`unit_id = 1` en `10.101.21.24`):

1. **Barrido SNMP global sin filtro de unidad (`snmp.service.ts:124, 189-208, 245`):** `executeSweep` consulta todas las filas de `printers WHERE ip_printer IS NOT NULL`. Además, `syncAssetFromSnmp` (`463-491`) sobrescribe `assets.marca/modelo/serie` cuando el SNMP difiere — si dos regiones compartieran una IP privada o un servidor remoto barriera otra U.O., corrompería el inventario en `sai`.
2. **Ausencia de filtro `assets.estado <> 'BAJA'` y `asset_assignments.is_current = true`:** `Asset` no mapea `estado` y `currentAssignment` no filtra `is_current = true`. Equipos dados de baja (ej. `10.101.14.99`, `asset_id = 810`) siguen entrando en barridos, KPIs y Excel, y los correos pueden usar un resguardante anterior.
3. **Pérdida de consumo en reemplazo de hardware (`snmp.service.ts:607-609`):** Al sustituir un equipo viejo (`~250,000` págs) por uno nuevo (`~0` págs) en el mismo `asset_id`, `if (printTotalDelta < 0) printTotalDelta = 0` descarta las hojas impresas posteriores al cambio.
4. **Visibilidad restringida a 1 solo `unit_id` + bug `areaId` (`printers.controller.ts:369-465`):** Un informático que atiende más de una Unidad Operativa (ej. Jalisco + Colima) solo ve `users.unit_id`, y varios endpoints `:id/*` pasan `user.areaId` a `validatePrinterAccess(id, userUnitId)`, devolviendo `403` si el departamento no coincide con la unidad.
5. **Colisión de IPs en carga masiva de Excel (`printers-excel.service.ts:123-129`) y singleton global `sweepState` (`snmp.service.ts:35-46`):** La carga de historial busca por `ipPrinter` sin filtrar `unit_id`, y el estado de barrido es compartido globalmente entre unidades.

---

## 2. Decisión

Ejecutar en **Fase 1** (previo a cualquier módulo de papel o auditoría) las siguientes correcciones obligatorias y 100% compatibles hacia atrás con Oaxaca:

1. **Barrido SNMP acotado por `SNMP_UNIT_IDS`:**
   - Nueva variable de entorno opcional `SNMP_UNIT_IDS` (lista separada por comas, ej. `1` en Oaxaca, `4,6` en Occidente). Si se omite, el barrido toma todas las unidades presentes en la BD (compatibilidad legado); en producción nacional debe declararse explícitamente.
   - `syncAssetFromSnmp` se restringe a equipos dentro de `SNMP_UNIT_IDS` y se controla con bandera explícita `SNMP_ALLOW_ASSET_OVERWRITE=false` por defecto (registrando discrepancias como alerta en lugar de sobrescribir silenciosamente `sai.assets`).
2. **Filtro de equipos activos y resguardo vigente:**
   - Mapear `estado` y `activo` en `Asset` y filtrar `assets.estado <> 'BAJA'` en barridos SNMP, KPIs, alertas y reportes.
   - Filtrar siempre `asset_assignments.is_current = true` al consultar el responsable actual.
3. **Cálculo seguro de deltas ante reemplazo de serie:**
   - Cuando `currentTotal < previousReading` y `assets.serie` cambió (o el contador retrocedió por sustitución de equipo), registrar el tramo del equipo nuevo tomando `currentTotal` como consumo post-cambio en lugar de truncar a `0`.
4. **Autorización multi-unidad nacional:**
   - Resolver las unidades autorizadas del usuario como `UNION(users.unit_id, unit_technicians.unit_id WHERE is_active = true)` (y todas las unidades para `super_admin`).
   - Corregir `user.areaId` → `user.unitId` (o validación contra el conjunto de unidades autorizadas) en `printers.controller.ts`.
   - Filtrar `processExcelHistory` por `unit_id` y particionar `sweepState` por `unit_id`.
5. **Seguridad Git para Oaxaca:**
   - Etiqueta de respaldo `backup/pre-nacional-paper-control-2026-12-18` sobre `main` (`2a0ba17`); todo desarrollo en rama separada con pruebas Jest/Vitest antes de cualquier merge.

---

## 3. Consecuencias

- **Positivas:** Oaxaca sigue operando sin interrupciones; Jalisco + Colima y cualquier nueva Unidad Operativa nacional pueden incorporarse sin colisiones de red ni corrupción de datos; se eliminan bugs latentes de producción.
- **Compromisos:** Cada servidor regional de SMIAB debe declarar su `SNMP_UNIT_IDS` en `.env` al actualizar a la versión nacional.
