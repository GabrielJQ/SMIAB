# ADR-006: Generación del PDF Oficial APB 2026 y Ruteo de Correos vía Puppeteer y Nodemailer de SMIAB

- **Estado:** Aceptado (18 dic 2026)
- **Ámbito:** `OfficialDocsModule` — automatización del Oficio `ALIMENTACIÓN/UAF/GS/SIT/553/2026`

---

## 1. Contexto

El Oficio `ALIMENTACIÓN/UAF/GS/SIT/553/2026` exige el formato **"Registro de Distribución de Papel" (APB Actualización 2026)** con estadística del equipo adjunta y el reporte consolidado mensual en cajas dentro de los primeros **5 días hábiles** de cada mes.

SMIAB **ya opera en producción** un pipeline probado de generación de PDF vía **Puppeteer** (HTML → A4 PDF con cola `p-limit(1)` para controlar ~200 MB RAM por render) y envío SMTP con **Nodemailer** (`ReportsConsumablesService` + `MailerModule`).

---

## 2. Decisión

1. **Reutilizar el pipeline Puppeteer (`p-limit(1)`) + Nodemailer ya existente en SMIAB** para implementar `OfficialDocsModule` (evitando introducir una librería PDF secundaria en otro lenguaje).
2. **Estructura del PDF Oficial APB 2026 (2 páginas):**
   - **Página 1 — Formato oficial "Registro de Distribución de Papel" (APB 2026):** plantilla HTML/CSS exacta al formato oficial (`INDUSTRIAS SANDOVAL (SERVICIO ADMINISTRADO)`), poblando automáticamente desde `sai`:
     - Lugar y fecha dinámicos según la Unidad Operativa (en lugar de `"Ciudad de México"` fijo).
     - Ubicación (Área de adscripción, Dirección/Gerencia, Subgerencia, Unidad Operativa, Almacén).
     - Receptor (`Nombre completo`, `Correo institucional`, `Número de empleado / expediente` desde `asset_assignments.is_current = true`).
     - Detalles del equipo (`Marca = Kyocera`, `Modelo = ECOSYS MA4000wifx`, `No. Serie`, `ID = asset_id`, `IP` + referencia a bandeja `PF-1100`).
     - Cantidad de paquetes / cajas entregadas (ej. `10 paquetes / 1 caja`), contador real de hojas impresas, merma declarada y bloques de firma (`Entrega` / `Recibe`).
   - **Página 2 — Anexo "Estadística del Equipo":** evidencia tabular del contador inicial, contador actual, consumo del periodo, estado de conciliación de la caja y hash `SHA-256`.
3. **Matriz determinística de ruteo de correos (resuelta desde `sai`):**

| Flujo | Para (`To`) | Con Copia (`CC`) |
|-------|-------------|------------------|
| **PDF oficial por entrega / sede** | `MESA DE SERVICIO ALIMENTACION BIENESTAR <mesadeservicio@alimentacionbienestar.gob.mx>` | Informático(s) de la U.O. (`unit_technicians` + `users admin`) + Subgerente de Operaciones de la U.O. + Responsable vigente del equipo/almacén (Jefe de Almacén o Subjefe de Bodega como en El Tuito) — siempre deduplicado. |
| **Consolidado mensual y solicitud en cajas (días 1–5 hábiles)** | `lcalderond@alimentacionbienestar.gob.mx`, `aortizm@alimentacionbienestar.gob.mx` | Informático(s) de la U.O. + Subgerente de Operaciones de la U.O. |

4. **Guardrails de seguridad y entregabilidad:**
   - Interruptor `OFFICIAL_MAIL_DRY_RUN=true` por defecto: renderiza el PDF y registra vista previa sin enviar correos externos hasta activación explícita.
   - Clave de idempotencia en `print_control_dispatch_log` (`delivery_id` / `period + unit_id`) para impedir envíos duplicados.
   - Validación SPF/DMARC: para envíos a dominios externos/institucionales (`mesadeservicio`, `SIT`), se recomienda usar SMTP institucional autenticado configurado por entorno; `diconsaparsmart@gmail.com` se reserva prioritariamente para el reporte interno bisemanal de auditoría (o como respaldo solo tras confirmar que no cae en spam institucional).

---

## 3. Alternativas Consideradas

| Alternativa | Por qué se descartó |
|-------------|---------------------|
| Usar ReportLab / WeasyPrint en un servicio Python separado | Duplicaría infraestructura cuando SMIAB ya mantiene Chromium + Puppeteer + Nodemailer operando con `p-limit(1)`. |
| Rellenar el PDF muestra original como AcroForm | El PDF oficial carece de campos AcroForm y contiene textos de ejemplo incrustados (`EJEMPLO: DIRECCIÓN DE ASUNTOS JURÍDICOS`); el render HTML→PDF con Puppeteer garantiza fidelidad visual y escalabilidad nacional. |

---

## 4. Consecuencias

- **Positivas:** Tiempo de generación/despacho de 17+ formatos reducido a minutos; cero errores de captura de series, expedientes o correos; total trazabilidad (`SHA-256` + `message_id`).
- **Compromisos:** Respetar estrictamente la cola `p-limit(1)` al generar lotes mensuales de 17+ PDFs en paralelo para evitar picos de RAM en servidores con memoria acotada.
