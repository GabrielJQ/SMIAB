# Manual de Despliegue — SMIAB (servidor Linux + LAMPP)

Guía para instalar y mantener SMIAB junto a **SAI** en el mismo host (producción Oaxaca: `10.101.21.24`).

Rutas típicas:

| Pieza | Path |
|-------|------|
| SMIAB monorepo | `/var/www/smiab` |
| SAI Laravel | `/opt/lampp/htdocs/sai` |
| Backend dist | `/var/www/smiab/bienestar-printers-backend/dist` |
| Front `.next` | `/var/www/smiab/bienestar-printers-frontend/.next` |

---

## 1. Dependencias del servidor

```bash
sudo apt-get update
# Node.js 20 LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo npm install -g pm2
# Dependencias Chromium/Puppeteer según docs de Puppeteer en Linux
```

LAMPP/Apache ya sirve SAI; SMIAB se expone por **proxy inverso** a Node.

---

## 2. Backend NestJS

```bash
cd /var/www/smiab/bienestar-printers-backend
cp .env.example .env   # solo si no existe; no sobrescribir producción
npm install
npm run build
pm2 start ecosystem.config.js   # nombre: smiab-api, puerto 3000
pm2 save
```

### Variables mínimas / nacionales (`.env`)

```bash
SUPABASE_URL=...
SUPABASE_SERVICE_ROLE_KEY=...
DATABASE_URL=postgresql://...

SNMP_MODE=production
SNMP_UNIT_IDS=1                    # Oaxaca: solo U.O. 1 (recomendado)
SNMP_ALLOW_ASSET_OVERWRITE=false

SMTP_HOST=...
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
SMTP_FROM=...

OFFICIAL_MAIL_DRY_RUN=true
AUDIT_MAIL_DRY_RUN=true
CCRX_DRY_RUN=true
```

Tras editar `.env`:

```bash
pm2 restart smiab-api --update-env
```

---

## 3. Frontend Next.js

```bash
cd /var/www/smiab/bienestar-printers-frontend
# .env.local (no commitear)
# NEXT_PUBLIC_API_URL=http://10.101.21.24/smiab/api
# NEXT_PUBLIC_SAI_URL=http://10.101.21.24/sai
npm install
npm run build
pm2 start ecosystem.config.js   # nombre: smiab-front, puerto 3001
pm2 save
```

`next.config.ts` ya define `basePath: '/smiab'`.

---

## 4. Apache (proxy inverso)

Habilitar `proxy`, `proxy_http`, `headers` (y SSL si aplica). Ejemplo conceptual:

```apache
ProxyPass        /smiab/api/  http://127.0.0.1:3000/
ProxyPassReverse /smiab/api/  http://127.0.0.1:3000/

ProxyPass        /smiab/      http://127.0.0.1:3001/smiab/
ProxyPassReverse /smiab/      http://127.0.0.1:3001/smiab/
```

Ajustar según el vhost real del servidor. Detalle HTTPS: [AJUSTES_HTTPS.md](./AJUSTES_HTTPS.md).

---

## 5. SAI (Laravel) — requisitos de integración

En `/opt/lampp/htdocs/sai`:

- Rutas `GET /smiab/get-token` y `POST /smiab/refresh-token` (middleware `smiab.token`).
- `SMIAB_FRONTEND_URL` en `.env` apuntando al origen del front (sin path o según config AdminLTE).
- CORS con paths `smiab/*` hacia el origen del front.

Ver flujo completo: [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md).

---

## 6. Actualización de versión (después de `git pull`)

```bash
cd /var/www/smiab
git pull origin main

cd bienestar-printers-backend
npm run build
pm2 restart smiab-api --update-env

cd ../bienestar-printers-frontend
npm run build
pm2 restart smiab-front
```

Verificación:

```bash
pm2 list
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/api
```

Código `200` en `/api` (Swagger) indica que Nest arrancó y TypeORM conectó.

---

## 7. Rollback

```bash
cd /var/www/smiab
git checkout backup/pre-nacional-paper-control-2026-12-18
cd bienestar-printers-backend && npm run build && pm2 restart smiab-api
cd ../bienestar-printers-frontend && npm run build && pm2 restart smiab-front
```

---

## 8. Nombres PM2 correctos

| Correcto | Incorrecto |
|----------|------------|
| `smiab-api` | — |
| `smiab-front` | `smiab-web` |

Procedimientos extendidos: [REINICIO_PM2.md](./REINICIO_PM2.md).
