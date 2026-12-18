# Arquitectura Unificada del Sistema SMIAB / SAI (Nivel Nacional)

**Decisión arquitectónica central:** Consolidar todas las capacidades (monitoreo SNMP, control de papel bond por caja, generación oficial de PDF APB 2026, Kyocera Job Accounting por `expediente` y auditoría bisemanal por Unidad Operativa) dentro del **monorepo productivo `SMIAB` (NestJS 11 + Next.js 16)** conectado a **Supabase nube `sai`**, manteniendo compatibilidad total con la operación vigente de Oaxaca y escalabilidad a todas las Unidades Operativas del país.

---

## 1. Separación de Responsabilidades (DDD)

| Sistema / Capa | Responsabilidad | Autoridad sobre... |
|----------------|-----------------|--------------------|
| **SAI (Laravel)** | Gestión de inventario físico, altas/bajas de activos, resguardantes, departamentos, empleados y técnicos de unidad. Emite/renueva JWT Supabase para el bridge SMIAB. | **Datos Maestros (SSOT) + sesión** |
| **SMIAB Backend (NestJS 11)** | Barrido SNMP segmentado por U.O., cierre mensual, conciliación de cajas de papel, extracción CCRX de Job Accounting, motor de auditoría bisemanal, render PDF (Puppeteer) y despacho de correos (Nodemailer). | **Telemetría, Control de Papel y Auditoría** |
| **SMIAB Frontend (Next.js 16)** | Tablero multi-unidad por perfil, inventario de cajas/entregas, descarga/envío de formatos PDF APB 2026 y bandeja de alertas de auditoría. | **Visualización y Operación** |
| **Supabase `sai` (Postgres 17)** | Persistencia compartida nacional: tablas Core SAI + tablas de telemetría SMIAB + tablas satélite `print_control_*`. | **Persistencia Unificada** |

### 1.1 Identidad y autorización (resumen)

SMIAB no tiene login propio: el usuario entra por SAI; el front pide el access token a Laravel (`/smiab/get-token`) y Nest valida con `SupabaseAuthGuard` + (opcional) `RolesGuard`. El alcance de datos es `users.unit_id ∪ unit_technicians` (o todas las unidades si `super_admin`). El alcance de **barrido SNMP** lo fija `SNMP_UNIT_IDS` en el `.env` del servidor.

Detalle completo: **[AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md)**. Panorama del monorepo: **[OVERVIEW.md](./OVERVIEW.md)**.

---

## 2. Topología Nacional Multi-Unidad (Coexistencia sin Colisiones)

Dado que las impresoras residen en subredes privadas corporativas de cada región/unidad (`10.101.x.x` / `10.102.x.x`), el modelo soporta tanto **instancias regionales independientes** (cada una con `SNMP_UNIT_IDS` propio) como **una instancia centralizada con acceso WAN** hacia varias unidades:

```mermaid
flowchart TB
    subgraph OAX["Region Oaxaca (Instancia Produccion 10.101.21.24)"]
        MFP_OAX["MFP Valles Centrales / Istmo / Mixteca"]
        API_OAX["SMIAB Backend (SNMP_UNIT_IDS=1)"]
    end

    subgraph OCC["Region Occidente (Jalisco + Colima)"]
        MFP_OCC["17 Kyocera MA4000wifx (10.101.14.x / 10.101.9.129 / 10.102.x.x)"]
        API_OCC["SMIAB Backend (SNMP_UNIT_IDS=4,6)"]
    end

    subgraph NAC["Otras Unidades Operativas (Nacional)"]
        MFP_NAC["Flota Homologada Kyocera MA4000wifx + PF-1100"]
        API_NAC["SMIAB Backend (SNMP_UNIT_IDS=N)"]
    end

    subgraph CLOUD["Supabase Nube - Proyecto sai (Postgres 17)"]
        CORE["Core SAI (assets, printers, asset_assignments, employees, unit_technicians, users)"]
        TELEM["Telemetria SMIAB (printer_monthly_stats, printer_status_logs, alerts)"]
        SAT["Satelite Papel y Auditoria (print_control_*)"]
    end

    subgraph OUT["Notificaciones y Despacho"]
        MESA["Mesa de Servicio APB + CC Responsables"]
        SIT["SIT (Reporte Mensual 1-5 dias habiles)"]
        INF["Informaticos por U.O. (Auditoria Bisemanal)"]
    end

    MFP_OAX <-->|"SNMP + CCRX"| API_OAX
    MFP_OCC <-->|"SNMP + CCRX"| API_OCC
    MFP_NAC <-->|"SNMP + CCRX"| API_NAC

    API_OAX <-->|"HTTPS / Postgres"| CLOUD
    API_OCC <-->|"HTTPS / Postgres"| CLOUD
    API_NAC <-->|"HTTPS / Postgres"| CLOUD

    API_OCC -->|"Puppeteer PDF + Nodemailer"| MESA
    API_OCC -->|"Consolidado Mensual"| SIT
    API_OAX -->|"Auditoria U.O. 1"| INF
    API_OCC -->|"Auditoria U.O. 4 y 6"| INF
```

---

## 3. Arquitectura Modular del Backend (`bienestar-printers-backend`)

### Módulos existentes (conservados y endurecidos en Fase 1)
- `SupabaseModule`, `AuthModule`, `UsersModule`: validación ES256 JWKS y autorización multi-unidad basada en `users` + `unit_technicians`.
- `PrintersModule`: CRUD de lecturas, estadísticas, historial Excel y acceso por unidad (corrigiendo filtro `assets.estado <> 'BAJA'`, `asset_assignments.is_current = true` y bug `areaId` vs `unitId`).
- `SnmpModule`: barrido con `net-snmp`, drivers `KyoceraDriver` / `LexmarkDriver` / `GenericDriver`, cron 09:00 MX días hábiles y cierre mensual automático (extendido con `SNMP_UNIT_IDS` y detección de cambio de serie/reset).
- `TonersModule`, `ReportsModule`, `MailerModule`: alertas de tóner, exportación Excel, visual scraping con Puppeteer (`p-limit(1)` para prevenir OOM por consumo de ~200 MB/instancia) y envío SMTP con Nodemailer.

### Módulos nuevos (Fases 2–4, Arquitectura Hexagonal dentro de NestJS)

| Módulo nuevo | Responsabilidad | Base reutilizada |
|--------------|-----------------|------------------|
| `PaperControlModule` | Gestión de remesas, entregas de **1 caja (5,000 hojas)** por equipo, bandejas `PF-1100` y **motor de conciliación** (`OK`, `REORDER_SOON`, `EARLY_REQUEST_MISMATCH`, `UNTRACKED_SURPLUS`). | Tablas Core `sai` + `SnmpModule` |
| `OfficialDocsModule` | Generación del PDF oficial **"Registro de Distribución de Papel" (APB 2026)** de 2 páginas (formato + estadística real adjunta), despacho con `DRY_RUN` e idempotencia a Mesa de Servicio y consolidado mensual SIT. | `ReportsConsumablesService` (Puppeteer `p-limit(1)` + `MailerModule`) |
| `KyoceraAccountingModule` | Cliente HTTPS puro hacia Kyocera Command Center RX (puerto 443) con mutex por IP, warm-up, CSRF y `authLogout` obligatorio en `finally`; aprovisionamiento segmentado por sede (`<= 100` cuentas con `expediente`) y lectura de contadores/*Job Log*. | Protocolo verificado de `automatitation_remoto_kyocera_2026/kyocera_ccrx.py` |
| `AuditModule` | Reglas explicables `AUD-01..07` (volumen, horario, ráfagas de copia, palabras clave orientativas, visitante, offline >48 h y descuadre de caja) + cron bisemanal (martes 08:30 / viernes 14:30) segmentado por Unidad Operativa. | `unit_technicians` + `users (role='admin')` + `MailerModule` |

---

## 4. Modelo de Datos Satélite sobre Supabase `sai`

Se conservan intactas las tablas Core de `sai` y sus 3 triggers automáticos (`sync_printer_from_asset`, `sync_printer_from_network`, `fn_sync_printer_snapshot`). Todas las tablas nuevas llevan prefijo `print_control_`:

```mermaid
erDiagram
    units ||--o{ unit_technicians : "informaticos asignados"
    employees ||--o{ unit_technicians : "tecnico"
    units ||--o{ printers : "flota por U.O."
    assets ||--o| printers : "sync trigger"
    assets ||--o{ asset_assignments : "resguardo vigente (is_current=true)"
    employees ||--o{ asset_assignments : "responsable"
    assets ||--o| print_control_accessories : "bandeja PF-1100 y partida"
    print_control_paper_batches ||--o{ print_control_paper_deliveries : "remesa proveedor"
    assets ||--o{ print_control_paper_deliveries : "entrega caja 5000 hojas"
    print_control_paper_deliveries ||--o{ print_control_dispatch_log : "envio PDF y SHA-256"
    assets ||--o{ print_control_job_logs : "metadatos Job Accounting"
    employees ||--o{ print_control_job_logs : "expediente"
    units ||--o{ print_control_audit_alerts : "alerta por U.O."
    employees ||--o{ print_control_audit_alerts : "expediente observado"
```

---

## 5. Flujo de Conciliación de Caja de Papel y Auditoría Bisemanal

```mermaid
sequenceDiagram
    participant INF as Informatico U.O.
    participant API as SMIAB Backend (NestJS)
    participant MFP as Kyocera MA4000wifx
    participant SAI as Supabase sai
    participant MAIL as Nodemailer SMTP

    Note over INF,SAI: 1. Entrega de 1 Caja (5,000 hojas) a Almacen/Area
    INF->>API: Registrar entrega (asset_id, 1 caja, merma previa)
    API->>SAI: Leer contador SNMP actual + responsable + PF-1100
    API->>SAI: Abrir lote en print_control_paper_deliveries
    API->>API: Render PDF APB 2026 + hoja estadistica (Puppeteer p-limit 1)
    API->>MAIL: Enviar a mesadeservicio (CC: Informatico U.O., Subg. Op., Responsable)
    API->>SAI: Guardar SHA-256 y message_id en print_control_dispatch_log

    Note over API,SAI: 2. Monitoreo Diario (SNMP 09:00 MX)
    API->>MFP: SNMP GET contadores (solo SNMP_UNIT_IDS y estado != BAJA)
    API->>SAI: Actualizar printers + recalcular cuadre de caja abierta

    Note over API,MAIL: 3. Auditoria Bisemanal (Martes 08:30 y Viernes 14:30)
    API->>MFP: CCRX Login (mutex/IP) -> Job Counters + Job Log -> authLogout
    API->>SAI: Evaluar reglas AUD-01..07 (incl. descuadre de caja)
    API->>SAI: Resolver informaticos de cada U.O. (unit_technicians + users admin)
    API->>MAIL: Enviar consolidado por U.O. a sus informaticos asignados
```

---

## 6. Estado Verificado de Unidades Operativas y Flota Piloto Occidente (`sai`)

### Mapa actual de Unidades Operativas en `sai` (18 dic 2026)

| Región | `unit_id` | Unidad Operativa | Equipos activos | Informático(s) identificados en `sai` |
|--------|----------:|------------------|----------------:|---------------------------------------|
| OAXACA | `1` | Valles Centrales | `22` | Félix Fortino Armengol (`farmengol`), Luis Rey Barroso (`lbarroso`) |
| OAXACA | `2` | Istmo | `0` | Gudilia Gallegos (`ggallegos`) |
| OAXACA | `3` | Mixteca | `0` | Juan Alberto Mateos (`jmateos`) |
| OCCIDENTE | `4` | Jalisco *(administración conjunta Jalisco + Colima)* | `15` | Luis Enrique Gutiérrez (`lgutierrez`) |
| OCCIDENTE | `6` | Colima *(pertenece administrativamente a Jalisco)* | `2` | Luis Enrique Gutiérrez (`lgutierrez` — alta en `unit_technicians` en Fase 1) |
| METROPOLITANA | `28` | Metropolitana | `0` | José Héctor Cortez (`jcortez`) |
| SUROESTE / NOROESTE | `22, 23, 24` | Tapachula, Sinaloa, Sonora | `0` | Pendiente de incorporación progresiva nacional |

### Padrón actualizado de los 17 equipos Occidente (Jalisco + Colima — ya en `sai`)

Todos los equipos activos son **`Kyocera ECOSYS MA4000wifx`** (`ARRENDADO`, `INDUSTRIAS SANDOVAL`, `estado = 'OPERACION'`). El equipo retirado `10.101.14.99` (`asset_id = 810`) se conserva en `estado = 'BAJA'`.

| Partida | `asset_id` | IP | Unidad / Área (`sai`) | Serie MFP | Bandeja `PF-1100` | Responsable (`expediente`) |
|--------:|-----------:|----|-----------------------|-----------|-------------------|----------------------------|
| 1 | `812` | `10.101.14.14` | Jalisco / GERENCIA DE SUCURSAL | `1LT5Y04066` | `VFD57H3412` | Víctor Manuel Mejía Rodríguez (`1029`) |
| 2 | `818` | `10.101.14.2` | Jalisco / ABASTO | `1LT5Y04070` | `VFD57H3597` | Víctor Manuel Mejía Rodríguez (`1029`) |
| 3 | `809` | `10.101.14.3` | Jalisco / OPERACIONES | `1LT5Y04064` | `VFD57H3590` | Víctor Manuel Mejía Rodríguez (`1029`) |
| 4 | `808` | `10.101.14.1` | Jalisco / ADMINISTRACION Y FINANZAS | `1LT5Y04021` | `VFD57H3588` | Víctor Manuel Mejía Rodríguez (`1029`) |
| 5 | `819` | `10.101.14.4` | Jalisco / PERSONAL (RH — único) | `1LT5Y04062` | `VFD57H3583` | Víctor Manuel Mejía Rodríguez (`1029`) |
| 6 | `820` | `10.101.14.16` | Jalisco / TESORERIA (Caja) | `1LT5Y04061` | `VFD57H3578` | Víctor Manuel Mejía Rodríguez (`1029`) |
| 7 | `811` | `10.101.14.5` | Jalisco / CENTRAL JALISCO | `1LT5Y03977` | `VFD57H3574` | Enrique Delgadillo Reynoso (`1852`) |
| 8 | `821` | `10.102.21.129` | Jalisco / ZAPOTLAN DEL REY | `1LT5Y03974` | `VFD57H3404` | Guillermina Deorta Torres (`1327`) |
| 9 | `822` | `10.102.16.129` | Jalisco / HUESCALAPA | `1LT5Y03973` | `VFD57H3592` | Yolanda Contreras Álvarez (`1788`) |
| 10 | `823` | `10.101.9.129` | Colima / COLIMA | `1LT5Y03971` | `VFD57H3593` | Alma Rosa Peralta Rodríguez (`11647`) |
| 11 | `824` | `10.102.22.159` | Colima / MARUATA | `1LT5Y03967` | `VFD57H3589` | Isamar Jaqueline Mendoza Castañeda (`12258`) |
| 12 | `825` | `10.102.9.149` | Jalisco / COCULA | `1LT5Y03968` | `VFD57H3584` | María Edith Medina Orozco (`12744`) |
| 13 | `826` | `10.102.19.129` | Jalisco / SAN CLEMENTE *(Subjefe vacante)* | `1LT5Y04071` | `VFD57H3579` | Salvador Lepe Ventura (`6168`) |
| 14 | `827` | `10.102.18.129` | Jalisco / LO DE TERESA | `1LT5Y04069` | `VFD57H3576` | Rufina Rivera Castañeda (`1516`) |
| 15 | `828` | `10.102.17.140` | Jalisco / LA CONCEPCION | `1LT5Y04067` | `VFD57H3409` | Juan Manuel Zepeda Cárdenas (`4311`) |
| 16 | `829` | `10.102.20.129` | Jalisco / VALLE DE GUADALUPE | `1LT5Y04065` | `VFD57H3595` | Juan Manuel Valentín Sampayo (`11884`) |
| 17 | `813` | `10.102.14.129` | Jalisco / EL TUITO *(solo Subjefe)* | `1LT5Y04063` | `VFD57H3591` | Jaime Navarro Rodríguez (`6079`) |

---

## 7. Control de Recursos y Visual Scraping (Heredado de Producción)
- **Embudo de memoria (`p-limit(1)`):** Cada instancia de Puppeteer consume ~200 MB de RAM; `ReportsConsumablesService` y el nuevo `OfficialDocsModule` comparten disciplina de cola serializada con cierre obligatorio `browser.close()` en `finally` para evitar caídas por *Out of Memory (OOM)*.
- **Protección de red:** Los barridos SNMP mantienen `p-limit(5)`, cierre limpio de sockets y tolerancia a enlaces rurales offline sin bloquear el hilo principal de Node.js.
