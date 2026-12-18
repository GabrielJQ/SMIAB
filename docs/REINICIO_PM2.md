# Reinicio y despliegue de servicios PM2 (SMIAB)

## Vista general

```
SMIAB Backend (NestJS)  → puerto 3000 → Apache proxy /smiab/api
SMIAB Frontend (Next.js) → puerto 3001 → Apache proxy /smiab/
```

Ambos servicios se gestionan con PM2. Si el servidor se reinicia, PM2 los levanta automáticamente gracias a `pm2 startup` + `pm2 save`.

---

## 1. Backend (NestJS)

### 1.1 Build

```bash
cd /var/www/smiab/bienestar-printers-backend
npm run build
```

Esto compila TypeScript a JavaScript en la carpeta `dist/`.

### 1.2 Iniciar / Reiniciar con PM2

```bash
# Primera vez (crear el servicio)
npm run start:pm2

# Reiniciar después de un build
npm run pm2:restart

# O直接用 PM2:
pm2 restart smiab-api
```

### 1.3 Ver logs

```bash
npm run pm2:logs
# O directamente:
pm2 logs smiab-api
```

---

## 2. Frontend (Next.js)

### 2.1 Build

```bash
cd /var/www/smiab/bienestar-printers-frontend
npm run build
```

Esto genera la carpeta `.next/` con los archivos estáticos optimizados.

### 2.2 Iniciar / Reiniciar con PM2

```bash
# Primera vez (crear el servicio)
npm run start:pm2

# Reiniciar después de un build
npm run pm2:restart

# O直接用 PM2:
pm2 restart smiab-front
```

### 2.3 Ver logs

```bash
npm run pm2:logs
# O directamente:
pm2 logs smiab-front
```

---

## 3. Ambos servicios (full deploy)

```bash
# 1. Matar servicios viejos
pm2 delete all

# 2. Build backend
cd /var/www/smiab/bienestar-printers-backend
npm run build

# 3. Build frontend
cd /var/www/smiab/bienestar-printers-frontend
npm run build

# 4. Iniciar servicios con ecosystem files
cd /var/www/smiab/bienestar-printers-backend
pm2 start ecosystem.config.js

cd /var/www/smiab/bienestar-printers-frontend
pm2 start ecosystem.config.js

# 5. Guardar el estado para que sobreviva a reinicios del servidor
pm2 save

# 6. Verificar que ambos están online
pm2 list
```

---

## 4. Creación inicial de servicios PM2 (solo una vez)

### 4.1 Desde cero con opciones inline

Cuando los `ecosystem.config.js` no existen o se quiere crear el servicio manualmente:

```bash
# Backend (NestJS)
pm2 start dist/main.js \
  --name smiab-api \
  --max-memory-restart 512M \
  --autorestart true \
  --max-restarts 10 \
  --restart-delay 5000 \
  --kill-timeout 10000 \
  --listen-timeout 15000 \
  --log /root/.pm2/logs/smiab-api.log \
  --error /root/.pm2/logs/smiab-api-error.log \
  --output /root/.pm2/logs/smiab-api-out.log \
  --merge-logs \
  --time

# Frontend (Next.js)
pm2 start node_modules/next/dist/bin/next \
  --name smiab-front \
  -- start -p 3001 \
  --max-memory-restart 512M \
  --autorestart true \
  --max-restarts 10 \
  --restart-delay 5000 \
  --kill-timeout 10000 \
  --listen-timeout 20000 \
  --log /root/.pm2/logs/smiab-front.log \
  --error /root/.pm2/logs/smiab-front-error.log \
  --output /root/.pm2/logs/smiab-front-out.log \
  --merge-logs \
  --time
```

### 4.2 Con ecosystem.config.js (recomendado)

Los archivos `ecosystem.config.js` ya contienen toda la configuración empaquetada (memoria, reintentos, logs, etc.):

```bash
# Backend
pm2 start /var/www/smiab/bienestar-printers-backend/ecosystem.config.js

# Frontend
pm2 start /var/www/smiab/bienestar-printers-frontend/ecosystem.config.js
```

### 4.3 Verificar que los servicios están activos

```bash
pm2 list
```

Salida esperada:
```
┌────┬──────────────┬─────────┬──────┬─────────┬──────────┐
│ id │ name         │ status  │ cpu  │ memory  │ uptime   │
├────┼──────────────┼─────────┼──────┼─────────┼──────────┤
│ 0  │ smiab-api    │ online  │ 0%   │ 141.0mb │ 15m      │
│ 1  │ smiab-front  │ online  │ 0%   │ 159.1mb │ 12m      │
└────┴──────────────┴─────────┴──────┴─────────┴──────────┘
```

### 4.4 Guardar y configurar startup (solo una vez)

Después de crear los servicios, hay que persistirlos para que sobrevivan a reinicios del servidor:

```bash
# 1. Guardar la lista de procesos actual
pm2 save
# → Successfully saved in /root/.pm2/dump.pm2

# 2. Configurar PM2 para que inicie automáticamente al bootear
pm2 startup
# → Crea /etc/systemd/system/pm2-root.service
# → Habilita el servicio: systemctl enable pm2-root
```

### 4.5 Explicación de las opciones

| Opción | Valor | Qué hace |
|--------|-------|----------|
| `--name` | `smiab-api` / `smiab-front` | Nombre visible del proceso |
| `--max-memory-restart` | `512M` | Reinicia automáticamente si excede 512MB de RAM |
| `--autorestart` | `true` | Reinicia si el proceso muere inesperadamente |
| `--max-restarts` | `10` | Máximo de reinicios antes de detenerse (antiloop) |
| `--restart-delay` | `5000` | Espera 5 segundos entre reintentos |
| `--kill-timeout` | `10000` | Tiempo para graceful shutdown (SIGTERM) |
| `--listen-timeout` | `15000` / `20000` | Espera a que el proceso escuche antes de marcarlo online |
| `--time` | - | Agrega timestamp a cada línea de log |

---

## 5. Persistencia ante reinicios del servidor

```bash
# Guardar la lista actual de procesos
pm2 save

# Configurar inicio automático al bootear (ya está hecho, verificar):
pm2 startup
```

Los archivos de configuración de systemd:
- Servicio: `/etc/systemd/system/pm2-root.service`
- Responsable de ejecutar `pm2 resurrect` al iniciar el sistema

Para verificar que el servicio systemd está activo:

```bash
systemctl status pm2-root
```

---

## 6. Monitoreo

```bash
# Panel en tiempo real
pm2 monit

# Lista resumida
pm2 list

# Detalles de un proceso específico
pm2 show smiab-api
pm2 show smiab-front

# Logs en tiempo real de ambos
pm2 logs

# Logs de error solamente
pm2 logs smiab-api --err
pm2 logs smiab-front --err
```

---

## 7. Solución de problemas comunes

### "port 3000 already in use"
```bash
lsof -i :3000
kill -9 <PID>
pm2 restart smiab-api
```

### "Cannot find module" después de build
Asegurar que el build se ejecutó correctamente:
```bash
cd /var/www/smiab/bienestar-printers-backend
ls dist/main.js   # debe existir
```

### "Next.js page 404"
Verificar que el frontend se built:
```bash
cd /var/www/smiab/bienestar-printers-frontend
ls .next          # debe existir
```

### Servicios caídos después de reinicio del servidor
```bash
# Verificar que systemd levantó PM2
systemctl status pm2-root

# Si no está activo, reactivar:
pm2 resurrect
pm2 save
```

### Loop de redirección SAI → SMIAB
Ver logs de Laravel:
```bash
tail -f /opt/lampp/htdocs/sai/storage/logs/laravel.log | grep -i supabase
```
Si aparece `cURL error 77`, el certificado SSL de PHP no está configurado. Ver `docs/AJUSTES_HTTPS.md`.

### API no escucha en `:3000` / web sin datos
Síntoma: `pm2` muestra `smiab-api` online o en reinicio, pero `curl http://127.0.0.1:3000/api` falla (conexión rechazada) y el front no carga impresoras.

Causa frecuente (dic 2026): TypeORM no inicializa por columnas con `string | null` sin `type` explícito, p. ej.:

```text
DataTypeNotSupportedError: Data type "Object" in "Employee.expediente"
```

Mitigación ya en `main` (`933ebd3`): `expediente` y `status` con `@Column({ type: 'varchar', nullable: true })`.

Diagnóstico:

```bash
pm2 logs smiab-api --lines 80
# Debe verse "Nest application successfully started" y listening en 3000
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/api
```

Tras `git pull` + `npm run build` + `pm2 restart smiab-api`, el código HTTP debe ser `200`.

### Proceso `smiab-web` not found
El frontend se llama **`smiab-front`**, no `smiab-web`.

```bash
pm2 restart smiab-front
# o
pm2 start /var/www/smiab/bienestar-printers-frontend/ecosystem.config.js
```
