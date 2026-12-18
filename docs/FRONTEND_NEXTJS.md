# Frontend SMIAB — Next.js 16

Aplicación App Router con `basePath: '/smiab'`, pensada para abrirse **desde SAI** (mismo origen o CORS + cookies).

---

## 1. Estructura

```text
src/
├── app/                  # Rutas (dashboard, printers, toner, statistics, paper-control, audit)
├── components/
│   ├── layout/           # Navbar, MainLayout (identidad + selector U.O.)
│   ├── paper-control/    # PaperControlDashboard
│   ├── audit/            # AuditDashboard
│   ├── charts/ / ui/
├── services/
│   ├── api.ts            # Axios + bridge de token SAI + X-Unit-Id
│   ├── paperControlService.ts
│   ├── auditService.ts
├── store/useDashboardStore.ts   # unitName, authorizedUnits, selectedUnitId
└── hooks/
```

---

## 2. Autenticación (bridge SAI)

Archivo: `src/services/api.ts`

1. `sessionStorage.smiab_token`
2. Si falta → `GET {NEXT_PUBLIC_SAI_URL}/smiab/get-token` con `withCredentials: true`
3. Todas las llamadas Nest llevan `Authorization: Bearer …`
4. Si hay unidad seleccionada distinta de `all` → `X-Unit-Id`
5. Ante `401` → `POST …/smiab/refresh-token` y reintento; si falla → `window.location` al login SAI

`MainLayout` llama `GET /auth/me` para cargar `authorizedUnits` y el nombre de unidad.

Detalle: [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md).

---

## 3. Selector de Unidad Operativa

En `Navbar`:

- **1 unidad** (caso Oaxaca típico): solo muestra el nombre; no hay `<select>`.
- **2+ unidades** o consolidado `super_admin`: selector *Todas mis unidades* / cada U.O.; al cambiar invalida React Query y persiste en `sessionStorage` (`smiab_selected_unit_id`).

---

## 4. Rutas de aplicación

| Path (bajo `/smiab`) | Contenido |
|----------------------|-----------|
| `/dashboard` | KPIs |
| `/printers` | Flota y detalle |
| `/toner` | Tóner |
| `/statistics` | Impresión / stats |
| `/paper-control` | Semáforo de cajas, remesas, APB/SIT |
| `/audit` | Alertas AUD-01..07 y consumo por expediente |

---

## 5. Datos y caché

- **TanStack Query** para listados; invalidación al cambiar unidad o tras sync manual.
- **Zustand** (`useDashboardStore`) para identidad de unidad.

---

## 6. Variables de entorno (`.env.local`)

```bash
NEXT_PUBLIC_API_URL=http://10.101.21.24/smiab/api
NEXT_PUBLIC_SAI_URL=http://10.101.21.24/sai
```

En local: `http://127.0.0.1:3000` y `http://127.0.0.1:8000` (o el puerto de Laravel).

---

## 7. Build / PM2

```bash
cd /var/www/smiab/bienestar-printers-frontend
npm run build
pm2 restart smiab-front
```

Proceso: **`smiab-front`** (ecosystem en el mismo directorio). Puerto **3001**.
