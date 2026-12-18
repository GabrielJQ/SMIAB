# SMIAB — Sistema de Monitoreo de Impresoras y Activos de Bienestar

Monorepo NestJS + Next.js anidado bajo **SAI (Laravel)**. SAI es la fuente de verdad del inventario; SMIAB es el dominio de telemetría SNMP, control de papel, documentos oficiales APB 2026, Job Accounting (CCRX) y auditoría preventiva.

**Documentación completa:** [`docs/INDEX.md`](./docs/INDEX.md) · Panorama: [`docs/OVERVIEW.md`](./docs/OVERVIEW.md) · Auth/SAI/Roles: [`docs/AUTH_SAI_ROLES.md`](./docs/AUTH_SAI_ROLES.md)

---

## Componentes

| Componente | Tecnología | Puerto / path |
|------------|------------|---------------|
| SAI | Laravel (fuera de este repo: `/opt/lampp/htdocs/sai`) | `/sai` |
| Backend SMIAB | NestJS 11 + TypeORM + net-snmp | `:3000` → `/smiab/api` |
| Frontend SMIAB | Next.js 16 (`basePath: /smiab`) | `:3001` → `/smiab` |
| Datos | Supabase proyecto `sai` | Postgres compartido |

PM2 en producción: **`smiab-api`** y **`smiab-front`**.

---

## Desarrollo local

```bash
# Backend
cd bienestar-printers-backend
cp .env.example .env   # completar SUPABASE_* y DATABASE_URL
npm install && npm run start:dev

# Frontend
cd bienestar-printers-frontend
# .env.local: NEXT_PUBLIC_API_URL y NEXT_PUBLIC_SAI_URL
npm install && npm run dev
```

El frontend obtiene el JWT vía cookies de SAI (`/smiab/get-token`). Sin sesión SAI no hay datos.

---

## Variables críticas (backend)

| Variable | Default seguro | Notas |
|----------|----------------|-------|
| `DATABASE_URL` / `SUPABASE_*` | — | Obligatorias |
| `SNMP_MODE` | `production` \| `simulation` | |
| `SNMP_UNIT_IDS` | *(vacío = todas las U.O. en BD)* | En Oaxaca: `1` |
| `SNMP_ALLOW_ASSET_OVERWRITE` | `false` | Evita sobrescribir marca/modelo/serie |
| `OFFICIAL_MAIL_DRY_RUN` | `true` | PDF/correo APB |
| `AUDIT_MAIL_DRY_RUN` | `true` | Auditoría bisemanal |
| `CCRX_DRY_RUN` | `true` | Job Accounting |

Ver `.env.example` completo en el backend.

---

## Despliegue / reinicio (servidor)

```bash
cd /var/www/smiab && git pull origin main
cd bienestar-printers-backend && npm run build && pm2 restart smiab-api --update-env
cd ../bienestar-printers-frontend && npm run build && pm2 restart smiab-front
```

Detalle: [`docs/REINICIO_PM2.md`](./docs/REINICIO_PM2.md) · [`docs/MANUAL_DESPLIEGUE.md`](./docs/MANUAL_DESPLIEGUE.md)

**Rollback:** `git checkout backup/pre-nacional-paper-control-2026-12-18` + rebuild + `pm2 restart`.

---

## Gobernanza

- [Constitución](./docs/CONSTITUTION.md)
- [PRD nacional](./docs/PRD.md)
- [Roadmap Fases 0–4](./docs/ROADMAP.md)
- [ADRs](./docs/ADRs/)

### Compodoc (API interna)

```bash
cd bienestar-printers-backend && npm run docs
# http://localhost:8080
```

La carpeta `/documentation` está en `.gitignore`.
