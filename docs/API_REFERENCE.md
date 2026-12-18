# API Reference: SMIAB Backend (NestJS)

OpenAPI/Swagger en runtime: `GET /api` (puerto 3000; vía Apache `/smiab/api/...`).

## Autenticación y alcance

| Mecanismo | Detalle |
|-----------|---------|
| Auth | `Authorization: Bearer <JWT Supabase>` emitido/refrescado vía SAI (`/smiab/get-token`, `/smiab/refresh-token`) |
| Guard | `SupabaseAuthGuard` (valida JWT + usuario en `public.users`) |
| Roles | `RolesGuard` + `@Roles('super_admin'\|'admin'\|'collaborator'\|'visitor')` cuando el endpoint lo declara |
| Unidad | Query `?unitId=` o cabecera `X-Unit-Id` (opcional). Validado contra `users.unit_id ∪ unit_technicians`. Sin valor / `all` → consolidado de unidades autorizadas |
| Identidad | `GET /auth/me` — perfil + `unitIds` / `authorizedUnits` |

Documentación completa de guards y puente SAI: [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md).

Sin Bearer → `401`. Unidad no autorizada → `403`.

**Excepciones públicas:** `GET /health` no exige JWT. `GET /health/supabase` exige auth + roles `super_admin|admin`.

**Nota de roles:** si un método no declara `@Roles(...)`, basta estar autenticado (cualquier rol con unidad). Ej.: muchos GET de impresoras/tóner/papel/audit; `TonersController` no usa `RolesGuard`. Matriz detallada: [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md).

---

## 📠 Endpoints Principales

### 📤 Importación de Historial (Excel)
**Endpoint:** `POST /printers/history/upload`

Permite la carga masiva de contadores de impresión desde un archivo Excel institucional.

-   **Parámetros (Multipart):**
    -   `file`: Binario del archivo Excel (.xlsx).
    -   `year`: Año al que pertenecen los datos.
    -   `month`: Mes correspondiente (1-12).
-   **Matemática del Cálculo de Deltas:** El archivo Excel cargado por el usuario contiene la "Lectura Total" (histórico acumulado) de la máquina. El sistema NO guarda esta cifra directamente como consumo, sino que realiza una resta algebraica:
    -   `Consumo Mes Actual = (Lectura Excel) - (Lectura Mes Anterior Registrado en DB)`.
    -   El resultado de esta operación es el **Delta** que se persiste para las gráficas de consumo real.

---

### 📧 Solicitud de Consumibles
**Endpoint:** `POST /printers/:id/request-consumables`

Dispara un flujo de correo institucional solicitando tóner para una impresora específica.

-   **Parámetros:**
    -   `id`: UUID de la impresora en SMIAB.
    -   `email` (Body): Destinatario adicional (opcional).
-   **Flujo de Datos y SQL Joins:** Al procesar esta solicitud, el backend realiza una serie de **JOINs dinámicos** en la base de datos utilizando el `asset_id`. Esto permite extraer en tiempo real la información del resguardante actual almacenada en el dominio SAI:
    -   Datos extraídos: Área de adscripción, Centro de Trabajo, Horario de atención y datos de contacto seleccionados.
-   **Generación de Tabla HTML:** El sistema popula dinámicamente una plantilla HTML con estos datos para que el correo llegue listo para su gestión administrativa.

---

### 📊 Métricas y Estadísticas
**Endpoints:**
-   `GET /printers/unit/history?year=2024&month=3`: Recupera el consumo mensual comparado de toda la unidad.
-   `GET /printers/unit/top-consumers`: Lista las impresoras con mayor volumen de impresión del mes.

---

## 🌐 Extensión Nacional Multi-Unidad (Fases 1–4)

### Cabecera de Alcance por Unidad Operativa
Todos los endpoints de consulta y operación por unidad aceptan opcionalmente `?unitId=<id>` o la cabecera HTTP `X-Unit-Id: <id>` (validada estrictamente contra el conjunto de unidades autorizadas del usuario en `users.unit_id ∪ unit_technicians`). Si se omite (o es `all`), devuelve la vista consolidada de las unidades autorizadas del usuario.

### 📦 Control de Papel Bond (`/paper-control`)
- `GET /paper-control/overview`: Semáforo de conciliación por equipo (`OK`, `REORDER_SOON`, `EARLY_REQUEST_MISMATCH`, `UNTRACKED_SURPLUS`), bandejas `PF-1100`, resguardante vigente (`is_current = true`) y saldo de remesas.
- `GET /paper-control/batches` · `POST /paper-control/batches`: Consulta y alta de remesas de papel (Industrias Sandoval).
- `GET /paper-control/deliveries` · `POST /paper-control/deliveries`: Consulta y entrega de cajas (`1 caja = 5,000 hojas`) capturando contador SNMP inicial y evaluando reposición prematura (`AUD-07`).
- `PATCH /paper-control/deliveries/:id/waste`: Declaración de merma y recálculo de conciliación.
- `POST /paper-control/reconcile`: Recálculo masivo de cajas abiertas en alcance.

### 📄 Documentos Oficiales APB 2026 y SIT (`/official-docs`)
- `GET /official-docs/deliveries/:id/preview` · `GET /official-docs/deliveries/:id/pdf`: Vista previa HTML y descarga del PDF oficial de 2 páginas ("Registro de Distribución de Papel" + anexo "Estadística del Equipo" con cabecera `X-Document-Sha256`).
- `POST /official-docs/deliveries/:id/dispatch`: Despacho idempotente a Mesa de Servicio + CC dinámico por U.O. (`OFFICIAL_MAIL_DRY_RUN=true` por defecto).
- `GET /official-docs/sit-monthly?year=&month=` · `POST /official-docs/sit-monthly/dispatch`: Consolidado mensual y proyección de cajas para SIT con factor estacional dic–ene (`OFFICIAL_MAIL_DRY_RUN=true` por defecto).
- `GET /official-docs/dispatch-log`: Bitácora de envíos y hashes `SHA-256`.

### 🔐 Kyocera Job Accounting (`/kyocera-accounting`)
- `GET /kyocera-accounting/devices/:assetId/plan`: Plan segmentado (`<= 100` cuentas locales por `expediente`, cuenta `VISITANTE_CONTROLADO` y bajas automáticas).
- `POST /kyocera-accounting/devices/:assetId/sync`: Sincronización y sondeo CCRX serializado con mutex exclusivo por IP y `authLogout` garantizado (`CCRX_DRY_RUN=true` por defecto).
- `GET /kyocera-accounting/counters` · `POST /kyocera-accounting/devices/:assetId/counters`: Contadores acumulados por `expediente`.
- `GET /kyocera-accounting/jobs` · `POST /kyocera-accounting/devices/:assetId/jobs`: Metadatos de trabajos (`document_name <= 120` caracteres, sin captura de contenido).

### 🛡️ Auditoría Preventiva Bisemanal (`/audit`)
- `GET /audit/alerts?status=&severity=&ruleCode=`: Bandeja de alertas explicables `AUD-01..07` por U.O.
- `POST /audit/alerts/:id/review`: Resolución humana (`REVIEWED` / `DISMISSED` + notas; Constitución P5).
- `POST /audit/run`: Ejecución bajo demanda de reglas `AUD-01..07` en alcance.
- `POST /audit/dispatch-biweekly`: Generación/despacho del reporte concentrado bisemanal (martes 08:30 / viernes 14:30 MX, `AUDIT_MAIL_DRY_RUN=true` por defecto).

---

> [!NOTE]
> Todos los endpoints requieren autenticación mediante un **Bearer Token (Supabase JWT)**. La falta del token resultará en un error `401 Unauthorized`.
