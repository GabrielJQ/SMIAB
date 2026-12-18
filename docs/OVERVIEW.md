# Panorama del Proyecto SMIAB (estado productivo — dic 2026)

Documento de orientación rápida del monorepo y su relación con SAI. Para detalle de autenticación/roles ver [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md). Para despliegue ver [MANUAL_DESPLIEGUE.md](./MANUAL_DESPLIEGUE.md) y [REINICIO_PM2.md](./REINICIO_PM2.md).

---

## 1. Qué es SMIAB

**SMIAB** (Sistema de Monitoreo de Impresoras y Activos de Bienestar) es el dominio de **telemetría y control operativo** de multifuncionales. No es dueño del inventario maestro: ese rol lo tiene **SAI** (Laravel + Supabase `sai`).

| Pieza | Ubicación típica (servidor Oaxaca) | Rol |
|-------|-------------------------------------|-----|
| **SAI (Laravel)** | `/opt/lampp/htdocs/sai` | SSOT de activos, empleados, usuarios, resguardos; emite sesión + tokens Supabase para SMIAB |
| **SMIAB Backend (NestJS 11)** | `/var/www/smiab/bienestar-printers-backend` | API REST, SNMP, papel, PDF APB, CCRX, auditoría |
| **SMIAB Frontend (Next.js 16)** | `/var/www/smiab/bienestar-printers-frontend` | UI bajo `basePath: /smiab` |
| **Supabase `sai`** | Postgres nube | Persistencia compartida Core SAI + telemetría + `print_control_*` |
| **Apache / LAMPP** | Proxy inverso | Expone `/sai` y `/smiab` (API → `:3000`, front → `:3001`) |

---

## 2. Monorepo (`/var/www/smiab`)

```text
SMIAB/
├── bienestar-printers-backend/   # NestJS — API + jobs
├── bienestar-printers-frontend/  # Next.js — UI
├── database/migrations/          # SQL satélite versionado
├── docs/                         # Gobernanza + técnica + ops
└── README.md
```

### Backend — módulos

| Módulo | Función |
|--------|---------|
| `AuthModule` / `UsersModule` | JWT Supabase + usuario interno SAI + multi-unidad |
| `PrintersModule` | Inventario operativo, KPIs, Excel, alertas, consumibles |
| `SnmpModule` | Barrido SNMP, cierre mensual, sync condicionado de assets |
| `TonersModule` / `ReportsModule` | Historial tóner y reportes/Puppeteer |
| `PaperControlModule` | Cajas 5,000 hojas, bandejas PF-1100, semáforo de conciliación |
| `OfficialDocsModule` | PDF APB 2026 + consolidado SIT (DRY_RUN) |
| `KyoceraAccountingModule` | Job Accounting CCRX por `expediente` (DRY_RUN) |
| `AuditModule` | Reglas AUD-01..07 + cron bisemanal (DRY_RUN) |

### Frontend — rutas (`basePath /smiab`)

| Ruta | Pantalla |
|------|----------|
| `/dashboard` | KPIs de unidad |
| `/printers` | Flota / detalle |
| `/toner` | Consumo de tóner |
| `/statistics` | Impresión |
| `/paper-control` | Control de papel / APB / SIT |
| `/audit` | Alertas AUD + expediente |

---

## 3. Flujo de usuario (vista de alto nivel)

```mermaid
sequenceDiagram
    actor U as Usuario
    participant SAI as SAI Laravel
    participant FB as Next.js /smiab
    participant API as NestJS :3000
    participant DB as Supabase sai

    U->>SAI: Login institucional
    SAI->>DB: Auth Supabase (access + refresh)
    SAI->>SAI: session smiab_access_token
    U->>SAI: Menú Impresoras / SMIAB
    SAI->>FB: Abre frontend (SMIAB_FRONTEND_URL/smiab)
    FB->>SAI: GET /smiab/get-token (cookie)
    FB->>API: Bearer JWT + opcional X-Unit-Id
    API->>DB: users + unit_technicians + printers...
    API-->>FB: Datos acotados a unidades autorizadas
```

---

## 4. Estado de entrega nacional (dic 2026)

- **PR #1 fusionado a `main`** (`feat/national-paper-control-and-audit`).
- **Rollback:** tag `backup/pre-nacional-paper-control-2026-12-18` → `2a0ba17`.
- **Hotfix arranque:** `Employee.expediente` / `status` con `type: 'varchar'` (`933ebd3`) — sin esto TypeORM no conecta y el API no escucha en `:3000`.
- **Guardrails por defecto:** `SNMP_ALLOW_ASSET_OVERWRITE=false`, `OFFICIAL_MAIL_DRY_RUN=true`, `AUDIT_MAIL_DRY_RUN=true`, `CCRX_DRY_RUN=true`.
- **Producción Oaxaca:** conviene `SNMP_UNIT_IDS=1` explícito (omitir = barre todas las unidades en BD).

---

## 5. Procesos PM2 (nombres reales)

| Proceso | Puerto | Ecosystem |
|---------|--------|-----------|
| `smiab-api` | 3000 | `bienestar-printers-backend/ecosystem.config.js` |
| `smiab-front` | 3001 | `bienestar-printers-frontend/ecosystem.config.js` |

> No usar `smiab-web`: ese nombre no existe en este servidor.

---

## 6. Lectura recomendada

1. [CONSTITUTION.md](./CONSTITUTION.md) — límites no negociables  
2. [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md) — puente SAI, guards, roles, multi-unidad  
3. [ARQUITECTURA.md](./ARQUITECTURA.md) — módulos y topología  
4. [API_REFERENCE.md](./API_REFERENCE.md) — endpoints  
5. [MANUAL_DESPLIEGUE.md](./MANUAL_DESPLIEGUE.md) / [REINICIO_PM2.md](./REINICIO_PM2.md) — ops  
