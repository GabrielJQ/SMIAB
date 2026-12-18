# PRD — SMIAB Nacional: Control de Impresiones, Conciliación de Papel Bond y Auditoría Interna

**Versión:** 2.0 (Homologado sobre el monorepo productivo `SMIAB`)  
**Alcance:** Nacional — todas las Unidades Operativas del **Programa de Abasto Rural (PAR)** y Oficinas Centrales de **Alimentación para el Bienestar** que operan bajo el contrato nacional homologado de Servicio Administrado (**Industrias Sandoval**, `PSG/053/2025`, flota homologada `Kyocera ECOSYS MA4000wifx` + bandeja `PF-1100`).  
**Marco normativo:** Oficio `ALIMENTACIÓN/UAF/GS/SIT/553/2026` (14 dic 2026) y Formato **"Registro de Distribución de Papel" (APB Actualización 2026)**.

---

## 1. Problema y Propuesta de Valor

### Qué resuelve hoy SMIAB (base existente en Oaxaca)
SMIAB ya monitorea por SNMP los contadores de páginas, copias y niveles de tóner en `sai`, ejecuta cierre mensual automático en `printer_monthly_stats`, genera alertas de tóner, exporta Excel y envía solicitudes de consumibles con PDF vía Puppeteer/Nodemailer.

### Qué brechas críticas cierra esta evolución nacional
1. **Control físico vs. digital del papel bond (modelo de 1 caja por almacén):** Cada almacén/área recibe **1 caja de papel (10 paquetes = 5,000 hojas)** y se hace responsable de su uso. Hoy no existe un motor que contraste automáticamente las hojas entregadas contra el contador real SNMP + merma para confirmar si **cuadra**, alertar reabasto antes de agotarse o detectar desvíos inexplicables.
2. **Automatización del Oficio 553/2026:** Generar sin captura manual el formato oficial **"Registro de Distribución de Papel" (APB 2026)** con estadística real adjunta, despacharlo a Mesa de Servicio con las copias correspondientes y producir el consolidado mensual en cajas para SIT dentro de los **primeros 5 días hábiles del mes**.
3. **Trazabilidad por usuario (`expediente`) y auditoría bisemanal por Unidad Operativa:** Atribuir impresiones y fotocopias al número de empleado mediante **Kyocera Job Accounting** y enviar un reporte concentrado **2 veces por semana** directamente al/los informáticos responsables de **cada Unidad Operativa** (ej. Valles Centrales → Fortino y Luis Rey Barroso; Jalisco-Colima → Luis Enrique Gutiérrez; y así en todo el país).
4. **Blindaje multi-unidad nacional:** Corregir las dependencias implícitas de instancia única de Oaxaca en `SMIAB` (`unit_id` único, barrido SNMP sin filtro de unidad, falta de filtro `estado = 'BAJA'` y pérdida de deltas en cambio de equipo).

---

## 2. Actores Nacionales y Resolución Dinámica de Destinatarios

Ningún correo o persona se fija en código; todo se resuelve dinámicamente desde Supabase `sai`:

| Actor | Origen en Supabase `sai` | Responsabilidad en el sistema |
|-------|--------------------------|-------------------------------|
| **Informáticos de Unidad Operativa** | Unión deduplicada de `unit_technicians (is_active = true)` + `users (role = 'admin', unit_id)` + respaldo `employees` en área `INFORMATICA` | Administran su(s) Unidad(es) Operativa(s), reciben el reporte bisemanal de auditoría de su jurisdicción, registran entregas de cajas y supervisan solicitudes. *Soporta que un mismo informático atienda unidades administrativamente agrupadas (caso real: Jalisco `unit_id=4` y Colima `unit_id=6` pertenecen administrativamente a Jalisco bajo Luis Enrique Gutiérrez) y que una unidad tenga varios informáticos (ej. Valles Centrales: Félix Fortino Armengol + Luis Rey Barroso).* |
| **Responsable de Equipo / Almacén** | `asset_assignments (is_current = true)` → `employees` | Jefe de Almacén, Subjefe de Bodega (cuando no hay jefe, ej. El Tuito) o Subgerente de Operaciones (oficinas). Custodia la caja de papel asignada, declara merma y recibe copia del PDF oficial. |
| **Subgerencia de Operaciones de la U.O.** | Configuración por U.O. / `departments` (`OPERACIONES`) | Recibe copia de los formatos PDF de distribución de papel de su Unidad Operativa. |
| **Mesa de Servicio APB** | `MESA DE SERVICIO ALIMENTACION BIENESTAR <mesadeservicio@alimentacionbienestar.gob.mx>` | Destinatario principal (`To`) de los formatos PDF oficiales generados. |
| **SIT (Oficinas Centrales)** | `lcalderond@alimentacionbienestar.gob.mx`, `aortizm@alimentacionbienestar.gob.mx` | Destinatarios del reporte mensual consolidado y requerimiento en cajas (días 1–5 hábiles, Oficio 553/2026). |
| **Super Admin Nacional** | `users (role = 'super_admin')` | Visibilidad consolidada multi-unidad / multi-región para seguimiento nacional. |

---

## 3. Requerimientos Funcionales

### M1 — Blindaje Multi-Unidad y Saneamiento de Telemetría (Prerrequisito Nacional)
- **RF-1.1:** Filtrar barridos SNMP por variable de entorno `SNMP_UNIT_IDS` (ej. Oaxaca `1`, Occidente `4,6`, o lista vacía = modo legado compatible) para evitar que un servidor regional consulte IPs privadas de otra región o sobrescriba `assets` ajenos.
- **RF-1.2:** Excluir globalmente equipos con `assets.estado = 'BAJA'` (o `activo = 'NO'`) de barridos SNMP, KPIs, alertas y reportes Excel, manteniendo su histórico intacto.
- **RF-1.3:** Filtrar `asset_assignments` estrictamente por `is_current = true` al resolver el responsable vigente de cada equipo.
- **RF-1.4:** Detectar reemplazos físicos de equipo (cambio de `assets.serie` o reinicio de contador) para evitar que el delta mensual se trunque a `0` y pierda las impresiones posteriores al cambio.
- **RF-1.5:** Permitir que un Enlace Informático asignado a múltiples Unidades Operativas en `unit_technicians` (ej. Jalisco `unit_id=4` y Colima `unit_id=6`) visualice y opere todas sus unidades asignadas desde SMIAB, y corregir el bug `areaId` vs `unitId` en `printers.controller.ts`.

### M2 — Control de Papel Bond y Motor de Conciliación por Caja (5,000 Hojas)
- **RF-2.1:** Registrar remesas recibidas del proveedor (`Industrias Sandoval`) por Unidad Operativa y asignar entregas de **1 caja estándar (`10 paquetes = 5,000 hojas`, parametrizable)** por multifuncional/almacén en `print_control_paper_deliveries`, capturando automáticamente el **contador SNMP inicial** (`counter_at_delivery`) y el responsable vigente en `sai`.
- **RF-2.2:** Vincular estructuralmente cada multifuncional con su bandeja adicional `PF-1100` (`VFD57H...`) y partida en `print_control_accessories` (manteniendo sincronía con `asset_assignments.observations`).
- **RF-2.3:** Evaluar automáticamente tras cada lectura SNMP el **cuadre físico vs. digital** de la caja abierta de cada equipo:
  - `hojas_consumidas = contador_actual - contador_entrega` (ajustado por swaps).
  - `hojas_justificadas = hojas_consumidas + merma_declarada`.
  - `remanente_estimado = hojas_entregadas - hojas_justificadas`.
- **RF-2.4:** Clasificar cada equipo en 4 estados verificables de conciliación:
  1. **`OK` (Cuadra):** remanente estimado `> 20%` (`> 1,000 hojas`).
  2. **`REORDER_SOON` (Reabasto preventivo):** remanente estimado `<= 20%` (`<= 1,000 hojas`) y `>= 0` → sugiere/prepara la reposición de la siguiente caja antes de que el almacén se quede sin papel.
  3. **`EARLY_REQUEST_MISMATCH` (No cuadra — solicitud prematura):** se solicita nueva caja o se reporta agotamiento cuando `hojas_justificadas < 75%` de la caja entregada (faltante injustificado `> 1,250 hojas`) → dispara alerta de auditoría `AUD-07` al informático de la U.O.
  4. **`UNTRACKED_SURPLUS` (No cuadra — excedente no registrado):** el contador supera `hojas_entregadas + tolerancia` (ej. `> 5,500 hojas` contra una caja de `5,000`) sin registro de nueva entrega → indica entrega omitida en sistema o uso de papel externo.

### M3 — Generación de PDF Oficial APB 2026 y Despacho Automatizado
- **RF-3.1:** Reutilizar el motor **Puppeteer + Nodemailer** existente en SMIAB para generar un **PDF oficial de 2 páginas**:
  - **Página 1:** Réplica fiel del formato **"Registro de Distribución de Papel" (APB Actualización 2026)** poblado desde `sai` (Lugar/Fecha de la U.O., Área, Gerencia/Subgerencia, Unidad Operativa, Almacén, Nombre, Correo, Expediente, Marca `Kyocera`, Modelo `ECOSYS MA4000wifx`, Serie, `asset_id`, IP, referencia bandeja `PF-1100`, paquetes/cajas entregadas, contador real, merma y espacios de firma).
  - **Página 2:** Anexo automático **"Estadística del Equipo"** (`ADJUNTAR ESTADÍSTICA DEL EQUIPO`) con lecturas verificadas del periodo, estado de conciliación de caja y hash `SHA-256`.
- **RF-3.2:** Despachar automáticamente el PDF con matriz dinámica de destinatarios:
  - **Para (`To`):** `MESA DE SERVICIO ALIMENTACION BIENESTAR <mesadeservicio@alimentacionbienestar.gob.mx>`
  - **Con copia (`CC`):** Informático(s) de la Unidad Operativa + Subgerente de Operaciones de la U.O. + Responsable del equipo/almacén (Jefe de Almacén o Subjefe de Bodega en casos como El Tuito), deduplicando direcciones repetidas.
- **RF-3.3:** Generar dentro de los **primeros 5 días hábiles de cada mes** el **reporte consolidado mensual por Unidad Operativa** + cálculo sugerido de requerimiento en **cajas** para el mes subsecuente (con factor estacional configurable para diciembre–enero) listo para envío a SIT (`lcalderond@alimentacionbienestar.gob.mx` y `aortizm@alimentacionbienestar.gob.mx`).

### M4 — Trazabilidad por Usuario con Kyocera Job Accounting (`expediente`)
- **RF-4.1:** Habilitar **Kyocera Job Accounting** en la flota homologada `ECOSYS MA4000wifx` usando el **número de empleado (`employees.expediente`)** como `Account ID` (4–5 dígitos numéricos, compatible con el límite de **8 dígitos** del equipo).
- **RF-4.2:** Aprovisionar cuentas de forma **segmentada por sede/departamento** para respetar el tope de hardware de **100 cuentas locales por equipo** (en Jalisco + Colima existen `123` empleados activos, superando el tope si se cargaran todos en un solo equipo).
- **RF-4.3:** Extraer contadores por cuenta y metadatos recientes del *Job Log* vía Command Center RX (portando a NestJS/TypeScript el cliente HTTP con mutex por IP y `authLogout` obligatorio de `automatitation_remoto_kyocera_2026`).
- **RF-4.4:** Documentar y aplicar controles compensatorios para los **6 huecos residuales** conocidos (ver [ADR-004](./ADRs/ADR-004-job-accounting-by-employee-number.md)).

### M5 — Auditoría Preventiva y Reporte Concentrado Bisemanal por Unidad Operativa
- **RF-5.1:** Ejecutar un motor de reglas explicables (volumen atípico, horario no laboral, ráfagas de fotocopiado, palabras clave orientativas en nombre de archivo, uso de cuenta de visitante, equipo offline >48 h y **descuadre de caja de papel `AUD-07`**).
- **RF-5.2:** Enviar automáticamente **2 veces por semana** (martes 08:30 y viernes 14:30 hora Centro) un **reporte concentrado por cada Unidad Operativa**:
  - **Remitente:** cuenta dedicada de auditoría (`diconsaparsmart@gmail.com` o SMTP configurado por entorno).
  - **Destinatarios:** exclusivamente los **informáticos de la Unidad Operativa correspondiente** resueltos desde `unit_technicians` + `users (role = 'admin')` (ej. Valles Centrales → Fortino y Luis Rey Barroso; Jalisco-Colima → Luis Enrique Gutiérrez; Istmo → Gudilia Gallegos; Mixteca → Juan Alberto Mateos; etc.).
  - **Principio legal:** toda alerta es un insumo de revisión humana, nunca una sanción automática.

---

## 4. Requerimientos No Funcionales

| Dimensión | Requisito |
|-----------|-----------|
| **Compatibilidad Oaxaca** | Cero regresiones en endpoints, cron de 09:00, cierre mensual, Excel y alertas de tóner ya productivos en `10.101.21.24`. |
| **Escalabilidad nacional** | Soporte nativo para `N` Unidades Operativas y múltiples servidores recolectores regionales apuntando al mismo Supabase `sai` sin colisiones. |
| **Concurrencia y memoria** | Respetar `p-limit(1)` para Puppeteer (200 MB/instancia), `p-limit(5)` para SNMP y mutex exclusivo por IP para sesiones Admin CCRX. |
| **Idempotencia** | Re-ejecutar cierres, reportes bisemanales o despachos PDF jamás duplica registros ni reenvía correos ya entregados. |
| **Pruebas** | Cobertura automatizada con Jest (backend) y Vitest (frontend) para conciliación de cajas, filtros `BAJA`, deltas con swap, ruteo por U.O. y reglas de auditoría. |

---

## 5. Fuera de Alcance (Explícito)
- Captura de contenido visual/textual u OCR de documentos impresos ([Constitución P6](./CONSTITUTION.md)).
- Sanciones automáticas o emisión automatizada de actas administrativas ([Constitución P5](./CONSTITUTION.md)).
- Unidades y centros de acopio excluidos expresamente por Nota 2 del Oficio `553/2026` (Dirección de Acopio, Proyecto *El Maíz es la Raíz*, Dirección de Transformación y Agroindustria).
