# ADR-005: Alertas de Auditoría Bisemanales Segmentadas por Unidad Operativa vs. Prohibición de Sanciones Automatizadas

- **Estado:** Aceptado (18 dic 2026)
- **Ámbito:** `AuditModule` — control interno preventivo a nivel nacional

---

## 1. Contexto

Se requiere un mecanismo nacional de control interno que ayude a cada Enlace Informático a vigilar el uso adecuado de las multifuncionales y el cuadre de las cajas de papel de **su propia Unidad Operativa**, sin invadir otras unidades ni incurrir en riesgos legales/laborales por sanciones automáticas o captura de contenido confidencial (LGPDPPSO).

En Supabase `sai`, las Unidades Operativas ya cuentan con tablas productivas de administración informática:
- `public.unit_technicians` (`unit_id`, `employee_id`, `is_active = true`) — p. ej. Valles Centrales (`1`) → Félix Fortino Armengol; Istmo (`2`) → Gudilia Gallegos; Mixteca (`3`) → Juan Alberto Mateos; Jalisco (`4`) → Luis Enrique Gutiérrez; Metropolitana (`28`) → José Héctor Cortez.
- `public.users` (`role = 'admin'`, `unit_id`, `email`) — incluye informáticos adicionales de la misma U.O., como **Luis Rey Barroso** (`lbarroso@alimentacionbienestar.gob.mx`) en Valles Centrales (`unit_id = 1`).

---

## 2. Decisión

1. **Prohibir sanciones automatizadas y captura/OCR del contenido de documentos** ([Constitución P5 y P6](../CONSTITUTION.md)). Toda alerta es exclusivamente un insumo para revisión humana.
2. **Reporte concentrado 2 veces por semana (martes 08:30 y viernes 14:30 hora Centro) segmentado por Unidad Operativa:**
   - **Resolución dinámica de destinatarios por `unit_id` (cero hardcoding):**
     1. Todos los correos institucionales de `public.unit_technicians` (`WHERE unit_id = :u AND is_active = true`).
     2. Unión deduplicada con `public.users` (`WHERE unit_id = :u AND role = 'admin'` con dominio institucional `@alimentacionbienestar.gob.mx` o `@diconsa.gob.mx`).
     3. Respaldo si las dos anteriores están vacías: `employees` activos del departamento `INFORMATICA` de esa `unit_id`.
   - **Consolidación por técnico multi-unidad:** si un mismo informático atiende unidades administrativamente agrupadas (caso real: **Jalisco `unit_id = 4` y Colima `unit_id = 6`**, que pertenecen administrativamente a Jalisco bajo Luis Enrique Gutiérrez), el sistema agrupa ambas unidades en un **único correo consolidado** con secciones claras por sede.
   - **Ejemplo de ruteo real verificado en `sai`:**
     - `Valles Centrales (unit_id = 1)` → `farmengol@alimentacionbienestar.gob.mx`, `lbarroso@alimentacionbienestar.gob.mx`.
     - `Jalisco — incl. Colima (unit_id = 4 y 6)` → `lgutierrez@alimentacionbienestar.gob.mx`.
     - `Istmo (2)` → `ggallegos@alimentacionbienestar.gob.mx`.
     - `Mixteca (3)` → `jmateos@alimentacionbienestar.gob.mx`.
   - **Remitente:** cuenta dedicada configurada por entorno (ej. `diconsaparsmart@gmail.com` o SMTP institucional).
3. **Catálogo de 7 reglas explicables (cada alerta incluye evidencia exacta y causa):**

| Código | Regla | Umbral inicial (configurable) | Severidad |
|--------|-------|-------------------------------|-----------|
| `AUD-01` | **Volumen atípico por usuario (`expediente`)** | Consumo semanal `> media del área + 2σ` o superior a cuota asignada | Alta |
| `AUD-02` | **Actividad fuera de horario laboral** | Trabajos en fin de semana o fuera de `07:30–18:30` hora local | Media |
| `AUD-03` | **Ráfaga de fotocopiado sin archivo** | `>= 30` copias en `10 minutos` bajo un mismo `expediente` | Media |
| `AUD-04` | **Palabra clave orientativa en `Document Name`** | Coincidencia en diccionario editable (`tarea`, `primaria`, `catalogo`, `ropa`, `zapatos`, `invitacion`, `boleto`, `receta`, `examen`, `cv`, etc.) — siempre etiquetada *"Revisión humana sugerida"* | Informativa |
| `AUD-05` | **Uso de cuenta `VISITANTE_CONTROLADO`** | Cualquier consumo `> 0` páginas en cuenta de visitante de sede | Informativa |
| `AUD-06` | **Equipo sin telemetría (`> 48 h`)** | Equipo activo (`estado = 'OPERACION'`) sin lectura SNMP exitosa por `> 48 h` | Operativa |
| `AUD-07` | **Descuadre de caja de papel (`EARLY_REQUEST_MISMATCH` / `UNTRACKED_SURPLUS`)** | Solicitud de nueva caja con `< 75%` justificado por contador + merma, o consumo `> 110%` de hojas entregadas sin nueva entrega registrada | Alta / Media |

---

## 3. Alternativas Consideradas

| Alternativa | Por qué se descartó |
|-------------|---------------------|
| Enviar un único correo nacional con todas las U.O. a una lista fija | Rompe confidencialidad operativa entre Unidades Operativas y genera ruido masivo; cada informático debe recibir solo su jurisdicción. |
| Alertas por correo en tiempo real en cada impresión sospechosa | Produce fatiga de alertas y dificulta distinguir picos puntuales de tendencias reales. |
| Inspección OCR del contenido de impresión | Violación potencial de privacidad y seguridad (nóminas, CURPs, oficios confidenciales). |

---

## 4. Consecuencias

- **Positivas:** Autonomía real por Unidad Operativa a nivel nacional; cero correos hardcodeados; visibilidad bisemanal accionable sobre tanto el abuso por usuario como el cuadre físico-digital de cajas de papel.
- **Compromisos:** Mantener al día `unit_technicians` y `users (role = 'admin')` en `sai` cada vez que cambie un Enlace Informático (incluyendo el alta de Colima `unit_id = 6` para `employee_id = 366` en Fase 1/2).
