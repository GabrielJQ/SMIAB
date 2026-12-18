# Índice Maestro — Documentación SMIAB (Alcance Nacional)

**Propósito:** Centralizar en un único catálogo la gobernanza, especificaciones de producto, arquitectura técnica, decisiones arquitectónicas (ADR), hoja de ruta y manuales operativos de **SMIAB (Sistema de Monitoreo de Impresoras y Activos de Bienestar)** para su operación a **nivel nacional** sobre la base homologada de **Supabase `sai`**.

> [!IMPORTANT]
> **Estrategia de evolución segura:** La rama `main` refleja la versión productiva actual de Oaxaca (punto de respaldo etiquetado en `backup/pre-nacional-paper-control-2026-12-18`). La expansión nacional (control de papel por caja, PDF oficial APB 2026, Job Accounting por `expediente` y auditoría bisemanal por Unidad Operativa) se desarrolla y valida en ramas de funcionalidad antes de su integración.

---

## Rutas de lectura por rol

| Rol | Orden recomendado | Objetivo |
|-----|-------------------|----------|
| **Enlace Informático de Unidad Operativa** | [CONSTITUTION.md](./CONSTITUTION.md) → [PRD.md](./PRD.md) → [ROADMAP.md](./ROADMAP.md) | Alcance nacional, conciliación de cajas de papel, alertas bisemanales por U.O. y flujo oficial APB 2026. |
| **Arquitecto / Desarrollador Backend-Frontend** | [ARQUITECTURA.md](./ARQUITECTURA.md) → [ADRs](./ADRs/ADR-001-extend-smiab-monorepo-over-standalone-service.md) → [SNMP.md](./SNMP.md) → [API_REFERENCE.md](./API_REFERENCE.md) | Arquitectura NestJS/Next.js, blindaje multi-unidad para proteger Oaxaca, esquema satélite y protocolos SNMP/CCRX. |
| **Operaciones / Infraestructura (Servidor)** | [MANUAL_DESPLIEGUE.md](./MANUAL_DESPLIEGUE.md) → [REINICIO_PM2.md](./REINICIO_PM2.md) → [AJUSTES_HTTPS.md](./AJUSTES_HTTPS.md) | Despliegue PM2 + Apache, configuración HTTPS y operación diaria en sitio. |

---

## Mapa completo de documentación (`docs/`)

### 1. Gobernanza, Producto y Arquitectura Nacional
- [INDEX.md](./INDEX.md) — Índice maestro y rutas de lectura.
- [CONSTITUTION.md](./CONSTITUTION.md) — Principios no negociables, privacidad (LGPDPPSO), protección a producción y reglas de datos.
- [PRD.md](./PRD.md) — Requerimientos funcionales y no funcionales (alcance nacional, control por caja de 5,000 hojas, PDF APB 2026, Job Accounting y auditoría bisemanal por U.O.).
- [ARQUITECTURA.md](./ARQUITECTURA.md) — Arquitectura unificada NestJS + Next.js + Supabase `sai` + módulos nuevos y diagramas.
- [ROADMAP.md](./ROADMAP.md) — Plan de implementación por fases (blindaje multi-unidad primero, luego papel/PDF, Job Accounting y auditoría).
- [HANDOFF_FASE_1.md](./HANDOFF_FASE_1.md) — Documento de traspaso operativo de la Fase 1 (completada).
- [GUIA_CAMPO_JOB_ACCOUNTING.md](./GUIA_CAMPO_JOB_ACCOUNTING.md) — Guía rápida de 1 página para habilitar Kyocera Job Accounting (`expediente`) en campo y driver Windows.

### 2. Decisiones Arquitectónicas (ADRs)

| ID | Decisión | Estado |
|----|----------|--------|
| [ADR-001](./ADRs/ADR-001-extend-smiab-monorepo-over-standalone-service.md) | Extender el monorepo SMIAB (NestJS + Next.js) en lugar de mantener un segundo stack paralelo | Aceptado |
| [ADR-002](./ADRs/ADR-002-multi-unit-national-isolation-and-oaxaca-protection.md) | Aislamiento multi-unidad nacional, protección de producción en Oaxaca y corrección de deuda técnica crítica | Aceptado |
| [ADR-003](./ADRs/ADR-003-supabase-sai-satellite-schema-and-box-reconciliation.md) | Esquema satélite `print_control_*` en Supabase `sai`, bandejas `PF-1100` y motor de conciliación por caja de papel | Aceptado |
| [ADR-004](./ADRs/ADR-004-job-accounting-by-employee-number.md) | Kyocera Job Accounting por número de empleado (`expediente`), segmentación `< 100` cuentas y huecos residuales | Aceptado |
| [ADR-005](./ADRs/ADR-005-unit-scoped-biweekly-audit-alerts.md) | Alertas de auditoría bisemanales segmentadas por Unidad Operativa (`unit_technicians` + `users`) vs. prohibición de sanciones automáticas | Aceptado |
| [ADR-006](./ADRs/ADR-006-apb-2026-pdf-and-mail-routing-via-smiab-puppeteer.md) | Generación de PDF oficial APB 2026 reutilizando Puppeteer/Nodemailer de SMIAB y ruteo dinámico a Mesa de Servicio / SIT | Aceptado |

### 3. Documentación Técnica y Operativa Existente (Producción)
- [API_REFERENCE.md](./API_REFERENCE.md) — Referencia de endpoints REST y Swagger de `bienestar-printers-backend`.
- [FRONTEND_NEXTJS.md](./FRONTEND_NEXTJS.md) — Estructura y flujos de `bienestar-printers-frontend`.
- [SNMP.md](./SNMP.md) — Especificación detallada de drivers SNMP, OIDs Kyocera/Lexmark y manejo de errores.
- [MANUAL_DESPLIEGUE.md](./MANUAL_DESPLIEGUE.md) — Despliegue en servidor Linux (PM2 + Apache reverse proxy).
- [REINICIO_PM2.md](./REINICIO_PM2.md) — Procedimiento de reinicio seguro y diagnóstico de procesos PM2.
- [AJUSTES_HTTPS.md](./AJUSTES_HTTPS.md) — Configuración SSL/HTTPS y proxy inverso.

---

## Datos rápidos del ecosistema nacional

| Atributo | Valor verificado |
|----------|------------------|
| **Marco normativo** | Oficio `ALIMENTACIÓN/UAF/GS/SIT/553/2026` (14 dic 2026) — Servicio Administrado **Industrias Sandoval** (`PSG/053/2025`, `supplier_id = 3`). |
| **Flota homologada nacional** | Equipos multifuncionales arrendados homologados **Kyocera ECOSYS MA4000wifx** + bandeja adicional **PF-1100** (con transición gradual desde Lexmark MX722 / Kyocera M3145). |
| **Stack unificado** | Backend **NestJS 11** (TypeScript, TypeORM, `net-snmp`, Puppeteer, Nodemailer, ExcelJS) + Frontend **Next.js 16** (React 19, Tailwind 4) + **Supabase `sai`** (Postgres 17). |
| **Unidades activas en `sai`** | OAXACA (`Valles Centrales`, `Istmo`, `Mixteca`), OCCIDENTE (`Jalisco`, `Colima`), SUROESTE (`Tapachula`), NOROESTE (`Sinaloa`, `Sonora`), `Metropolitana` — extensible a todas las Unidades Operativas del país. |
| **Ruteo de auditoría bisemanal** | Dinámico por Unidad Operativa desde `public.unit_technicians` + `public.users (role = 'admin')` (ej. Valles Centrales → Fortino + Luis Rey Barroso; Jalisco-Colima → Luis Enrique Gutiérrez). |
| **Control de papel bond** | Entrega estándar de **1 caja (5,000 hojas / 10 paquetes)** por almacén/equipo con conciliación automática contra contador real SNMP + merma declarada. |
