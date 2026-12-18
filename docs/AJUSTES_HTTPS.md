# Ajustes de HTTPS y conectividad SAI-SMIAB

Mapa completo de autenticación (guards, roles, bridge de token): **[AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md)**.  
Este documento cubre el incidente SSL de PHP/cURL y el loop de login SAI ↔ SMIAB.

## Problema original

Al acceder a SMIAB desde SAI se producía un bucle de redirección:
```
SMIAB → SAI login → (auto-redirect) → SMIAB → SAI login → ...
```

### Causa raíz

PHP/cURL en XAMPP no podía verificar el certificado SSL de Supabase:

```
cURL error 77: error setting certificate verify locations: CApath: none
```

Esto provocaba que al iniciar sesión en SAI, el login contra Supabase Auth fallara silenciosamente. El usuario quedaba logueado en SAI pero sin tokens de Supabase, por lo que SMIAB nunca podía autenticarse.

### Árbol de dependencia

```
Usuario → SAI (Laravel) → Supabase Auth (HTTPS) → token JWT → SMIAB (NestJS)
                           ↑
                      cURL error 77 → CApath: none → SSL fail → no token
```

## Cambios realizados

### 1. Certificados CA en XAMPP

**Archivo:** `/opt/lampp/etc/ssl/certs/cacert.pem`
- Bundle actualizado (Mozilla CA certificates, febrero 2025)
- Permisos: 644, legible por cualquier usuario del sistema

### 2. Configuración de PHP

**Archivo:** `/opt/lampp/etc/php.ini`
- Movidas las directivas `curl.cainfo` y `openssl.cafile` a sus secciones correctas `[curl]` y `[openssl]`
- Antes estaban al final del archivo bajo `[opcache]`, lo que impedía su correcta aplicación
- Valores: `/opt/lampp/etc/ssl/certs/cacert.pem`

### 3. Configuración de Apache (httpd.conf)

**Archivo:** `/opt/lampp/etc/httpd.conf`

```apache
# Variable de entorno para Guzzle/HttpClient
SetEnv CURL_CA_BUNDLE "/opt/lampp/etc/ssl/certs/cacert.pem"

# Forzar rutas CA para el directorio de SAI
<Directory "/opt/lampp/htdocs/sai/public">
    php_admin_value curl.cainfo "/opt/lampp/etc/ssl/certs/cacert.pem"
    php_admin_value openssl.cafile "/opt/lampp/etc/ssl/certs/cacert.pem"
</Directory>
```

Estas directivas son específicas del directorio de SAI (`<Directory>`) y no afectan otros proyectos.

### 4. Break del redirect loop en SAI

**Archivo:** `/opt/lampp/htdocs/sai/app/Http/Middleware/EnsureSmiabToken.php`

Cuando un usuario existe en SAI pero no tiene `smiab_refresh_token` (porque el login a Supabase falló previamente), el middleware ahora:
1. Cierra la sesión de SAI
2. Redirige al login con un mensaje claro
3. Al re-ingresar, el login a Supabase funciona (SSL corregido)
4. Los tokens se guardan correctamente y SMIAB funciona

### 5. Timeout + reintentos en Supabase (Backend NestJS)

**Archivo:** `bienestar-printers-backend/src/integrations/supabase/supabase.service.ts`

- Timeout configurable vía `SUPABASE_TIMEOUT_MS` (default: 30s)
- Reintentos con backoff exponencial vía `SUPABASE_MAX_RETRIES` (default: 3)
- Solo reintenta errores de red (TypeError, connect timeout, ECONNRESET, ENOTFOUND, etc.)
- No reintenta errores lógicos de PostgREST (4xx/5xx)
- Custom fetch wrapper con `AbortController`

### 6. PM2 Ecosystem

**Archivos:**
- `bienestar-printers-backend/ecosystem.config.js` - Backend NestJS
- `bienestar-printers-frontend/ecosystem.config.js` - Frontend Next.js

Configuración:
- `autorestart: true` — reinicio automático
- `max_memory_restart: 512M` — límite de RAM
- `max_restarts: 10` + `restart_delay: 5000` — antiloop
- `listen_timeout: 15000-20000` — grace period
- `min_uptime: 10s` — estabilidad mínima
- `kill_timeout: 10000` — graceful shutdown

### 7. Scripts npm agregados

**Backend** (`bienestar-printers-backend/package.json`):
```
start:pm2 → pm2 start ecosystem.config.js
pm2:restart → pm2 restart smiab-api
pm2:stop → pm2 stop smiab-api
pm2:logs → pm2 logs smiab-api
pm2:monit → pm2 monit
```

**Frontend** (`bienestar-printers-frontend/package.json`):
```
start:pm2 → pm2 start ecosystem.config.js
pm2:restart → pm2 restart smiab-front
pm2:stop → pm2 stop smiab-front
pm2:logs → pm2 logs smiab-front
pm2:monit → pm2 monit
```

### 8. Variables de entorno nuevas

**Archivo:** `bienestar-printers-backend/.env`
```
SUPABASE_TIMEOUT_MS=30000
SUPABASE_MAX_RETRIES=3
```

## Impacto en otros proyectos

- `SetEnv CURL_CA_BUNDLE` en httpd.conf — beneficia a TODOS los proyectos PHP que hagan peticiones HTTPS externas (POA, CDT, etc.)
- Las directivas `php_admin_value` están encapsuladas en `<Directory "/opt/lampp/htdocs/sai/public">`, solo afectan a SAI
- Los bundles de certificados CA se actualizaron pero se mantienen en la misma ruta de XAMPP

## Flujo corregido

```
Usuario → SAI login → Laravel auth OK
                    → Supabase Auth login OK (SSL corregido)
                    → tokens guardados en sesión + DB
                    → redirección a SMIAB
                    → interceptor obtiene token vía /sai/smiab/get-token
                    → token JWT → NestJS valida → acceso concedido
```

## Comandos útiles

```bash
# Reiniciar Apache tras cambios de configuración
/opt/lampp/lampp restartapache

# Verificar que PHP puede conectar a Supabase vía SSL
# (Debe responder "Invalid API key" en vez de error SSL)
curl http://10.101.21.24/sai/ssl_test.php

# Verificar config de CA en PHP
echo "<?php echo ini_get('curl.cainfo');" | php

# Logs de SAI Laravel
tail -f /opt/lampp/htdocs/sai/storage/logs/laravel.log | grep -i supabase

# Logs de SMIAB
pm2 logs smiab-api
pm2 logs smiab-front
```
