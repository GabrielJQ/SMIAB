# Índice Maestro — Documentación SMIAB

**Propósito:** Catálogo único de gobernanza, producto, arquitectura, autenticación/SAI, API, frontend, SNMP y operación del monorepo **SMIAB**, conectado a **Supabase `sai`** y anidado bajo **SAI (Laravel)**.

> [!IMPORTANT]
> **Estado dic 2026:** Las Fases 0–4 nacionales están fusionadas en `main` (PR #1). Punto de rollback: tag `backup/pre-nacional-paper-control-2026-12-18` (`2a0ba17`). Hotfix de arranque TypeORM: `933ebd3` (`Employee.expediente` / `status` como `varchar`).

---

## Empezar aquí

| Necesitas… | Documento |
|------------|-----------|
| Entender el sistema en 5 minutos | [OVERVIEW.md](./OVERVIEW.md) |
| Cómo entra el usuario desde SAI, guards y roles | [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md) |
| Principios no negociables | [CONSTITUTION.md](./CONSTITUTION.md) |
| Desplegar / reiniciar en Oaxaca | [MANUAL_DESPLIEGUE.md](./MANUAL_DESPLIEGUE.md) · [REINICIO_PM2.md](./REINICIO_PM2.md) |

---

## Rutas de lectura por rol

| Rol | Orden recomendado |
|-----|-------------------|
| **Enlace Informático / Operación** | [OVERVIEW.md](./OVERVIEW.md) → [CONSTITUTION.md](./CONSTITUTION.md) → [PRD.md](./PRD.md) → [GUIA_CAMPO_JOB_ACCOUNTING.md](./GUIA_CAMPO_JOB_ACCOUNTING.md) |
| **Desarrollador Backend / Frontend** | [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md) → [ARQUITECTURA.md](./ARQUITECTURA.md) → [API_REFERENCE.md](./API_REFERENCE.md) → [FRONTEND_NEXTJS.md](./FRONTEND_NEXTJS.md) → [SNMP.md](./SNMP.md) → [ADRs](./ADRs/) |
| **Infra / Servidor** | [MANUAL_DESPLIEGUE.md](./MANUAL_DESPLIEGUE.md) → [REINICIO_PM2.md](./REINICIO_PM2.md) → [AJUSTES_HTTPS.md](./AJUSTES_HTTPS.md) → [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md) (§ fallos frecuentes) |

---

## Mapa completo (`docs/`)

### Gobernanza y producto
- [OVERVIEW.md](./OVERVIEW.md) — Panorama del monorepo, PM2, estado nacional.
- [CONSTITUTION.md](./CONSTITUTION.md) — Principios P1–P9, privacidad, protección de producción.
- [PRD.md](./PRD.md) — Requerimientos funcionales nacionales.
- [ROADMAP.md](./ROADMAP.md) — Fases 0–4 (estado de entrega).
- [HANDOFF_FASE_1.md](./HANDOFF_FASE_1.md) — Traspaso Fase 1 (blindaje multi-unidad).
- [GUIA_CAMPO_JOB_ACCOUNTING.md](./GUIA_CAMPO_JOB_ACCOUNTING.md) — Guía de campo CCRX / expediente.

### Identidad y seguridad (SAI ↔ SMIAB)
- [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md) — Login SAI, tokens Supabase, `SupabaseAuthGuard`, `RolesGuard`, multi-unidad, CORS, checklist de fallos.

### Arquitectura y ADRs
- [ARQUITECTURA.md](./ARQUITECTURA.md) — Topología multi-unidad, módulos Nest, satélite `print_control_*`.
- [ADR-001](./ADRs/ADR-001-extend-smiab-monorepo-over-standalone-service.md) — Extender monorepo vs servicio paralelo.
- [ADR-002](./ADRs/ADR-002-multi-unit-national-isolation-and-oaxaca-protection.md) — Aislamiento multi-unidad / Oaxaca.
- [ADR-003](./ADRs/ADR-003-supabase-sai-satellite-schema-and-box-reconciliation.md) — Esquema satélite y conciliación por caja.
- [ADR-004](./ADRs/ADR-004-job-accounting-by-employee-number.md) — Job Accounting por expediente.
- [ADR-005](./ADRs/ADR-005-unit-scoped-biweekly-audit-alerts.md) — Auditoría bisemanal por U.O.
- [ADR-006](./ADRs/ADR-006-apb-2026-pdf-and-mail-routing-via-smiab-puppeteer.md) — PDF APB 2026 y correo.

### Técnica
- [API_REFERENCE.md](./API_REFERENCE.md) — Endpoints REST (printers, papel, docs, CCRX, audit).
- [FRONTEND_NEXTJS.md](./FRONTEND_NEXTJS.md) — Next.js, rutas, token bridge, selector de unidad.
- [SNMP.md](./SNMP.md) — Drivers, OIDs, errores SNMP.

### Operación
- [MANUAL_DESPLIEGUE.md](./MANUAL_DESPLIEGUE.md) — Node, PM2, Apache, `.env`.
- [REINICIO_PM2.md](./REINICIO_PM2.md) — Build/restart `smiab-api` / `smiab-front` + troubleshooting.
- [AJUSTES_HTTPS.md](./AJUSTES_HTTPS.md) — SSL y proxy.

### Datos
- Migración satélite: `database/migrations/20261218_001_print_control_satellite_schema.sql`

---

## Datos rápidos del ecosistema

| Atributo | Valor |
|----------|--------|
| **Stack** | NestJS 11 + Next.js 16 + Supabase `sai` (Postgres) + SAI Laravel |
| **Producción Oaxaca** | `10.101.21.24` — API `:3000` / Front `:3001` vía Apache `/smiab` |
| **SAI en servidor** | `/opt/lampp/htdocs/sai` |
| **PM2** | `smiab-api`, `smiab-front` (no `smiab-web`) |
| **DRY_RUN por defecto** | Correo oficial, auditoría y CCRX en modo seguro hasta habilitar en `.env` |
| **SNMP alcance** | Declarar `SNMP_UNIT_IDS` (ej. `1` Oaxaca); omitir = todas las unidades en BD |
