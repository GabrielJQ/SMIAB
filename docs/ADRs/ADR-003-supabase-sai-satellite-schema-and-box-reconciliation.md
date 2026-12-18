# ADR-003: Esquema Satélite `print_control_*` en Supabase `sai`, Bandejas `PF-1100` y Motor de Conciliación por Caja

- **Estado:** Aceptado (18 dic 2026)
- **Ámbito:** Capa de datos en Supabase `sai` (`iabcqcjmdgvomkuhtmec`) y `PaperControlModule`

---

## 1. Contexto

El contrato nacional homologado de **Industrias Sandoval** (`PSG/053/2025`) entrega multifuncionales `Kyocera ECOSYS MA4000wifx` acompañadas de una bandeja adicional `PF-1100` (`VFD57H...`) y remesas de papel bond.

En operación, el control de papel se gestionará entregando **1 caja estándar (`10 paquetes = 5,000 hojas`)** a cada almacén/equipo para responsabilizar al encargado y monitorear automáticamente si el consumo real en la impresora **cuadra** con el papel entregado.

---

## 2. Decisión

### A. Extensión exclusivamente satélite (`print_control_*`)
No se alteran tablas Core de `sai` ni se toca `inventario_maestro`. Todas las tablas nuevas llevan prefijo `print_control_`, RLS habilitado y FK hacia `public.assets(id)`, `public.units(id)` y `public.employees(id)`:

| Tabla satélite | Propósito |
|----------------|-----------|
| `print_control_accessories` | Amarra estructuralmente cada multifuncional (`asset_id`) con su bandeja `PF-1100` (`serial_number`), `partida` y estado, independiente de futuras rotaciones de personal (complementando `asset_assignments.observations`). |
| `print_control_paper_batches` | Registra remesas recibidas de Industrias Sandoval por `unit_id` (fecha, cajas recibidas, acuse, saldo en almacén informático). |
| `print_control_paper_deliveries` | Registra cada entrega de caja/paquetes a un equipo (`asset_id`, `batch_id`, `employee_id`, `boxes_delivered`, `sheets_per_box` default `5000`, `counter_at_delivery`, `device_serial_at_delivery`, `waste_sheets_reported`, `reconciliation_status`, `status: OPEN|CLOSED`). |
| `print_control_dispatch_log` | Bitácora idempotente de correos y PDFs oficiales (`delivery_id` / `period`, `idempotency_key`, `pdf_sha256`, `to_list`, `cc_list`, `message_id`, `dry_run`, `sent_at`). |
| `print_control_job_logs` y `print_control_user_counters` | Metadatos de *Job Accounting* y *Job Log* por `expediente` (Fase 3). |
| `print_control_audit_alerts` | Alertas generadas por `AUD-01..07`, agrupadas por `unit_id` y trazabilidad de revisión humana (Fase 4). |

### B. Motor de Conciliación de Caja de Papel (Físico vs. Digital)
Para cada entrega abierta (`status = 'OPEN'`), tras cada barrido SNMP:
- `sheets_delivered = boxes_delivered * sheets_per_box` (default `1 * 5,000 = 5,000`).
- `sheets_consumed = max(0, current_counter - counter_at_delivery)` (ajustado ante cambio de `device_serial`).
- `sheets_accounted = sheets_consumed + waste_sheets_reported`.
- `estimated_remaining = sheets_delivered - sheets_accounted`.

| Estado (`reconciliation_status`) | Condición (umbrales configurables por U.O.) | Acción del sistema |
|----------------------------------|---------------------------------------------|--------------------|
| `OK` | `estimated_remaining > 20%` (`> 1,000` hojas) | Consumo normal; cuadra con el inventario entregado. |
| `REORDER_SOON` | `0 <= estimated_remaining <= 20%` (`<= 1,000` hojas) | Aviso de reabasto preventivo al informático de la U.O. y pre-borrador de siguiente entrega. |
| `EARLY_REQUEST_MISMATCH` | Solicitud de reposición cuando `sheets_accounted < 75%` (faltante sin justificar `> 1,250` hojas) | Dispara alerta de auditoría `AUD-07` (**no cuadra**) en el reporte bisemanal de la U.O. |
| `UNTRACKED_SURPLUS` | `sheets_accounted > sheets_delivered + 10%` (`> 5,500` hojas sin nueva entrega) | Alerta operativa: posible entrega no capturada en sistema o uso de papel externo. |

### C. Relación `N:M` en `unit_technicians`
- Alta de `(unit_id = 6 Colima, employee_id = 366)` en `public.unit_technicians` para reflejar formalmente que la U.O. Jalisco-Colima es atendida por el mismo Enlace Informático sin hardcoding.

---

## 3. Alternativas Consideradas

| Alternativa | Por qué se descartó |
|-------------|---------------------|
| Agregar columnas de papel y bandeja directo en `public.printers` / `public.assets` | Rompe separación de responsabilidades con SAI Laravel y no modela historial de múltiples cajas/entregas por equipo. |
| Llevar el control de cajas solo en Excel sin cruce contra contador SNMP | No detecta automáticamente solicitudes prematuras ni faltantes injustificados. |

---

## 4. Consecuencias

- **Positivas:** Cuadre automático y verificable de cada caja de 5,000 hojas en todo el país; trazabilidad independiente para las bandejas `PF-1100`; cero impacto en aplicaciones hermanas sobre `sai`.
- **Compromisos:** Exige que el Enlace Informático registre cada entrega de caja en SMIAB (1 clic, con contador inicial automático) para mantener el saldo exacto.
