# ADR-004: Kyocera Job Accounting por Número de Empleado (`expediente`), Segmentación `< 100` Cuentas y Huecos Residuales

- **Estado:** Aceptado (18 dic 2026)
- **Ámbito:** `KyoceraAccountingModule` — flota nacional homologada `Kyocera ECOSYS MA4000wifx`

---

## 1. Contexto

Dado que el parque arrendado es homologado a nivel nacional (**`Kyocera ECOSYS MA4000wifx`**), se requiere desglosar el consumo de impresiones y fotocopias **por usuario** utilizando el **número de empleado (`employees.expediente`)** de `sai` como identificador único.

### Restricciones verificadas de hardware vs. `sai.employees`
1. **Límites oficiales de `Kyocera ECOSYS MA4000wifx`:**
   - Longitud máxima de `Account ID`: **8 dígitos numéricos**.
   - Capacidad máxima de cuentas locales de Job Accounting: **100 cuentas por equipo**.
2. **Validación en `sai.employees` (muestra Occidente — Jalisco + Colima):**
   - **Jalisco:** `110` empleados activos (longitud máx. `expediente`: **5 dígitos**; `0` no numéricos).
   - **Colima:** `13` empleados activos (longitud máx. `expediente`: **5 dígitos**; `0` no numéricos).
   - **Total combinado:** `123` empleados activos (`> 100` cuentas máximas del equipo).

---

## 2. Decisión

1. **Usar `employees.expediente` como `Account ID`** en todas las `MA4000wifx` nacionales (100% compatible con los 8 dígitos máximos).
2. **Aprovisionamiento segmentado por sede/departamento (regla nacional):**
   - Cada multifuncional recibe exclusivamente los empleados con `status = 'Activo'` asignados a su `department_id` (o grupo de oficinas de su sede) + cuentas fijas de soporte/supervisión de su Unidad Operativa (Informático(s) de la U.O. y Subgerencia de Operaciones).
   - Cada almacén rural opera con **6–20 cuentas** y cada oficina con **10–40 cuentas**, muy por debajo del techo de 100.
3. **Configuración de baja fricción en campo:**
   - En PCs individuales: preconfigurar el `expediente` en el driver Kyocera Windows del usuario (impresión transparente).
   - En fotocopias en vidrio/ADF y PCs compartidas: solicitud obligatoria de código en pantalla/driver.
4. **Bajas automáticas sincronizadas con `sai`:**
   - Cuando `employees.status = 'Baja'` (ej. renuncias), la sincronización respalda el último contador de ese `expediente` y deshabilita su código en el equipo.

---

## 3. Catálogo Formal de Huecos Residuales y Controles Compensatorios

Se documentan de forma transparente los **6 huecos residuales** inherentes a Job Accounting local (sin tarjetas RFID ni inspección invasiva del spooler) y su justificación/mitigación:

| # | Hueco residual | Descripción | Riesgo | Control compensatorio |
|---|----------------|-------------|--------|-----------------------|
| **H1** | **Préstamo de `expediente` (PIN)** | Un usuario comparte su código o imprime desde una PC con el código de otro compañero guardado en el driver. | Medio | Política escrita de responsabilidad individual sobre el `expediente`; modo *"Solicitar código en cada trabajo"* obligatorio en PCs compartidas. |
| **H2** | **Fotocopiado personal en vidrio sin nombre de archivo** | Las copias físicas no generan `Document Name`; solo registran `expediente`, fecha/hora y número de copias. | Medio | Queda trazado **quién, cuándo y cuántas copias**. Regla `AUD-03` alerta ráfagas (`>= 30` copias en 10 min) y `AUD-01` alerta desvíos de volumen vs. puesto. |
| **H3** | **Archivos personales renombrados** | Una tarea escolar o catálogo renombrado como `Oficio.pdf` elude el diccionario de palabras clave. | Medio | El nombre de archivo (`AUD-04`) es señal secundaria; el control principal descansa en volumen atípico (`AUD-01`), fuera de horario (`AUD-02`) y cuadre de caja (`AUD-07`). |
| **H4** | **Wi-Fi Direct / USB sin código** | Impresiones desde celular o memoria USB podrían saltarse el registro si no se endurece el equipo. | Alto si no se cierra | Política estándar nacional en cada `MA4000wifx`: **deshabilitar Wi-Fi Direct** y activar `Unknown ID Job = Reject` para impresión, copia y USB. |
| **H5** | **Visitantes, auditores o personal de recién ingreso** | Personas aún no dadas de alta en `sai` no tendrían código en la sede. | Bajo | 1 cuenta `VISITANTE_CONTROLADO` por sede con cuota baja y notificación obligatoria (`AUD-05`) en el reporte bisemanal cada vez que registre consumo `> 0`. |
| **H6** | **Rotación del búfer circular de Job Log** | La memoria local de la MFP conserva un número finito de trabajos recientes. | Medio | Los **contadores acumulados por `expediente` no se borran**; el colector extrae el *Job Log* diariamente (antes de que rote el búfer) usando mutex por IP y `authLogout` garantizado. |

---

## 4. Consecuencias

- **Positivas:** Cobertura real de **impresiones y fotocopias** sin costo adicional de hardware ni licencias; funciona en almacenes rurales incluso cuando el enlace WAN está caído (validación local en la MFP).
- **Compromisos:** Requiere sondeo *read-only* inicial de los endpoints CGI de Job Accounting en CCRX y piloto de 2 semanas (Fase 3) antes del despliegue nacional.
