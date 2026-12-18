# Autenticación, Roles, Permisos y Unión SMIAB ↔ SAI

Fuente de verdad del código (dic 2026). Rutas SAI auditadas en `/opt/lampp/htdocs/sai`; backend en `bienestar-printers-backend/src/auth` y `src/modules/users`.

---

## 1. Modelo de identidad

SMIAB **no tiene login propio**. El usuario entra por **SAI (Laravel)**. Al autenticarse, SAI también inicia sesión en **Supabase Auth** y guarda:

| Dónde | Qué |
|-------|-----|
| Sesión Laravel | `smiab_access_token`, `smiab_expires_at` |
| Tabla `users` (SAI/Supabase) | `smiab_refresh_token`, `supabase_user_id`, `role`, `unit_id`, … |
| Meta HTML en layouts SAI | `<meta name="smiab-token" content="…">` (opcional) |

El frontend Next.js pide el access token a SAI con cookies (`withCredentials`) y lo envía al API Nest como `Authorization: Bearer <JWT>`.

---

## 2. Puente SAI → SMIAB (Laravel)

### Rutas (`/opt/lampp/htdocs/sai/routes/web.php`)

| Método | Ruta | Middleware | Función |
|--------|------|------------|---------|
| `GET` | `/smiab/get-token` | `auth` + `smiab.token` | Devuelve `{ access_token }` desde sesión |
| `POST` | `/smiab/refresh-token` | `auth` + `smiab.token` | Renueva tokens vía `SupabaseAuthService` |

### Middleware `smiab.token` (`EnsureSmiabToken`)

- Si no hay access token o expira en &lt; 5 min, intenta refresh con `users.smiab_refresh_token`.
- Si el refresh falla de forma irreversible, limpia sesión SMIAB y puede forzar re-login SAI.

### Login SAI (`AuthenticatedSessionController`)

Tras login local, autentica también en Supabase y llena sesión + `smiab_refresh_token`.

### Menú / CORS

- AdminLTE apunta a `env('SMIAB_FRONTEND_URL') . '/smiab'`.
- `config/cors.php` permite paths `smiab/*` desde el origen del frontend Next.

### Frontend (`bienestar-printers-frontend/src/services/api.ts`)

1. Lee `sessionStorage.smiab_token`.
2. Si falta → `GET {NEXT_PUBLIC_SAI_URL}/smiab/get-token` con cookies.
3. En cada request Nest: `Authorization: Bearer …`.
4. Si el usuario eligió una U.O. concreta: cabecera `X-Unit-Id`.
5. Ante `401` Nest → `POST …/smiab/refresh-token` y reintento; si falla → redirect a login SAI.

Variables front:

- `NEXT_PUBLIC_SAI_URL` — origen Laravel (ej. `http://10.101.21.24/sai` o `http://127.0.0.1:8000`)
- `NEXT_PUBLIC_API_URL` — API Nest vía proxy (ej. `http://10.101.21.24/smiab/api`)
- `basePath: '/smiab'` en `next.config.ts`

---

## 3. Cadena de guards en NestJS

```mermaid
flowchart LR
    REQ[Request Bearer JWT] --> JWT[Passport supabase-jwt]
    JWT --> SAG[SupabaseAuthGuard]
    SAG --> US[UsersService.findBySupabaseUserId]
    US --> UNITS[resolveAuthorizedUnits]
    UNITS --> REQ2[request.user normalizado]
    REQ2 --> RG[RolesGuard opcional @Roles]
    RG --> CTRL[Controller]
```

### 3.1 `SupabaseAuthGuard`

Archivo: `src/auth/guards/supabase-auth.guard.ts`

1. Valida JWT con estrategia Passport `supabase-jwt` (JWKS ES256 / configuración Supabase).
2. Exige `sub` + `email` en el payload.
3. Busca usuario interno en `public.users` por `supabase_user_id` (**no crea usuarios**; si no existe → `401`).
4. Resuelve unidades autorizadas (`resolveAuthorizedUnits`).
5. Normaliza `request.user`:

```ts
{
  supabase,          // payload JWT
  internal,          // fila users + unit_name + authorized_units
  unitId,            // unidad primaria (users.unit_id)
  unitIds,           // string[] autorizadas
  authorizedUnits,   // { id, name }[]
  areaId,            // legacy: department_id || unitId
  departmentId,
  regionId,
}
```

### 3.2 `RolesGuard` + `@Roles(...)`

Archivos: `src/auth/guards/roles.guard.ts`, `src/auth/decorators/roles.decorator.ts`

- Roles tipados: `'super_admin' | 'admin' | 'collaborator' | 'visitor'`.
- Si el endpoint **no** declara `@Roles`, basta estar autenticado.
- Si declara `@Roles`, el `internal.role` debe estar en la lista (match exacto, case-sensitive respecto al valor en BD).
- Fallo → `403 Forbidden`.

### 3.3 Decorador `@CurrentUser()` / `@CurrentUser('internal')`

Al pedir `'internal'`, enriquece con `unitIds`, `unitId`, `authorizedUnits` y `areaId` (legacy). Los controladores modernos usan `resolveRequestedUnitIds(user, queryUnitId || headerUnitId)`.

---

## 4. Multi-unidad (autorización de datos)

Archivos: `UsersService.resolveAuthorizedUnits`, `common/utils/unit-scope.ts`

| Rol / caso | Unidades efectivas |
|------------|--------------------|
| `super_admin` | Todas las filas de `public.units` |
| Resto | **UNION** de `users.unit_id` ∪ `unit_technicians.unit_id` donde `employee.email ≈ user.email` y `is_active = true` |

### Alcance de consulta (`resolveRequestedUnitIds`)

1. Sin unidades → `403` *El usuario no tiene una unidad asignada*.
2. Sin `unitId` / `X-Unit-Id` / valor `all` → consolida **todas** las autorizadas.
3. Con `unitId` o `X-Unit-Id` → debe pertenecer al conjunto autorizado; si no → `403`.

El frontend solo envía `X-Unit-Id` cuando el selector del Navbar elige una U.O. concreta (usuarios con **más de una** unidad). Con una sola unidad (caso típico Oaxaca) el selector no aparece.

> **Importante:** el aislamiento de **barrido SNMP** es distinto: variable de entorno `SNMP_UNIT_IDS` en el servidor. Autorización de usuario ≠ alcance de barrido de la instancia.

---

## 5. Matriz práctica de roles (API)

Los endpoints de solo lectura suelen ir solo con `SupabaseAuthGuard`. Escrituras / operaciones sensibles añaden `@Roles`:

| Acción típica | Roles frecuentes |
|---------------|------------------|
| Ver impresoras, KPIs, tóner, overview papel/audit | Autenticado (cualquier rol con unidad) |
| Upload Excel, sync SNMP manual, merma, altas papel | `super_admin`, `admin`, `collaborator` |
| Cierre mensual, dispatch correo oficial/auditoría, sync CCRX | `super_admin`, `admin` (a menudo sin `collaborator`) |
| Visitor | Lectura limitada donde el controlador lo permita explícitamente |

La fuente exacta es cada `*.controller.ts` con `@Roles(...)`. Si no hay decorador, el rol no restringe más allá de la autenticación + filtro de unidad.

---

## 6. Endpoint de identidad

`GET /auth/me` — `SupabaseAuthGuard` sin `@Roles`.

Devuelve el objeto `AuthenticatedUser` completo (supabase + internal + unitIds). El frontend lo usa en `MainLayout` para poblar nombre de unidad y el selector multi-unidad.

---

## 7. CORS Nest (`main.ts`)

Orígenes permitidos incluyen localhost y `http://10.101.21.24`.  
`allowedHeaders`: `Content-Type`, `Authorization`, `Accept`, **`X-Unit-Id`**.  
`credentials: true`.

Si se agrega un nuevo origen del front/SAI, hay que actualizar esta lista o las preflight fallarán.

---

## 8. DI de guards en módulos nuevos

`TonersModule` / `ReportsModule` importan `AuthModule` explícitamente.  
Los módulos nacionales (`paper-control`, `official-docs`, `kyocera-accounting`, `audit`) usan `@UseGuards(SupabaseAuthGuard, RolesGuard)` y en runtime responden `401` sin token (el guard se resuelve). Como **endurecimiento**, se recomienda importar `AuthModule` en esos módulos al estilo de `TonersModule` (no bloquea arranque hoy).

`AuthModule` importa `UsersModule` y exporta `SupabaseAuthGuard` + `RolesGuard`.

---

## 9. Checklist de fallos frecuentes

| Síntoma | Causa probable |
|---------|----------------|
| Web sin datos / API no escucha `:3000` | TypeORM no arranca (ej. `Employee.expediente` sin `type: 'varchar'`) |
| `401` en todas las llamadas Nest | Token ausente/expirado; falló `/smiab/get-token` o refresh |
| Redirect loop a login SAI | Refresh Supabase muerto; ver `EnsureSmiabToken` + logs Laravel |
| `403` unidad | `X-Unit-Id` fuera de `unitIds` autorizados |
| Lista vacía de impresoras con API OK | Usuario sin `unit_id` / sin `unit_technicians`; o filtro `BAJA`; o unidad incorrecta |
| Barrido toca otra región | Falta `SNMP_UNIT_IDS` en `.env` del servidor |

---

## 10. Notas adicionales (auditoría dic 2026)

- **Resolución multi-unidad:** el vínculo a `unit_technicians` es `users.email` → `employees.email` → `unit_technicians.employee_id` (no hay FK directa `users → unit_technicians`).
- **`createFromSupabase`:** existe en `UsersService` pero **no se usa** en el guard (política: solo usuarios ya registrados en SAI). No crear roles tipo `user` fuera del catálogo `super_admin|admin|collaborator|visitor`.
- **Cookies del bridge:** en producción SAI y SMIAB comparten host (`10.101.21.24` con paths `/sai` y `/smiab`). `SESSION_SAME_SITE=lax` + `credentials` permiten `get-token`/`refresh-token`. Detalle SSL histórico: [AJUSTES_HTTPS.md](./AJUSTES_HTTPS.md).
- **CORS Nest:** orígenes fijos en `main.ts` (no hay env para la lista). Incluir cualquier origin nuevo del navegador o fallarán preflight.
- **Ruteo de correo de auditoría** (`unit_technicians` + `users.role=admin`) es independiente de la autorización HTTP de la API.

---

## 11. Archivos clave

| Sistema | Ruta |
|---------|------|
| SAI get/refresh token | `/opt/lampp/htdocs/sai/routes/web.php` |
| SAI middleware token | `/opt/lampp/htdocs/sai/app/Http/Middleware/EnsureSmiabToken.php` |
| SAI refresh controller | `/opt/lampp/htdocs/sai/app/Http/Controllers/SmiabAuthController.php` |
| Nest guard auth | `bienestar-printers-backend/src/auth/guards/supabase-auth.guard.ts` |
| Nest guard roles | `bienestar-printers-backend/src/auth/guards/roles.guard.ts` |
| Nest multi-unidad | `bienestar-printers-backend/src/modules/users/users.service.ts` |
| Nest unit scope | `bienestar-printers-backend/src/common/utils/unit-scope.ts` |
| Front axios bridge | `bienestar-printers-frontend/src/services/api.ts` |
| Front selector U.O. | `bienestar-printers-frontend/src/components/layout/Navbar.tsx` |
