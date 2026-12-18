# Constitución y Gobernanza del Proyecto SMIAB (Nacional)

**Resumen:** Este documento define los principios no negociables, límites legales, garantías de estabilidad para producción y reglas de gobierno que rigen toda evolución de **SMIAB** a nivel nacional. Ningún cambio en código, base de datos o automatización puede contradecir estos principios sin una enmienda formal aprobada mediante ADR.

Complementos: identidad/roles/SAI → [AUTH_SAI_ROLES.md](./AUTH_SAI_ROLES.md); panorama del monorepo → [OVERVIEW.md](./OVERVIEW.md).

---

## 1. Principios Fundamentales (No Negociables)

| # | Principio | Regla operativa |
|---|-----------|-----------------|
| **P1** | **SAI es la única fuente de verdad del inventario** | Toda identidad de equipo, IP, ubicación, resguardante y Enlace Informático nace de Supabase `sai` (`assets`, `asset_network_interfaces`, `printers`, `asset_assignments`, `employees`, `departments`, `units`, `unit_technicians`, `users`). Prohibido hardcodear listas de correos, IPs o responsables en código. |
| **P2** | **Protección absoluta de producción (Oaxaca y futuras sedes)** | Todo cambio al monorepo debe preservar 100% de compatibilidad hacia atrás con la operación vigente de Oaxaca. Ninguna instancia regional puede barrer por SNMP ni sobrescribir activos pertenecientes a otra Unidad Operativa fuera de su alcance configurado (`SNMP_UNIT_IDS`). |
| **P3** | **Cero destrucción de históricos** | Equipos dados de baja (ej. `10.101.14.99`, `asset_id = 810`), asignaciones previas y lotes de papel cerrados jamás se eliminan con `DELETE`. Se conservan mediante `assets.estado = 'BAJA'`, `activo = 'NO'` y `asset_assignments.is_current = false` con `returned_at`, manteniendo intactos `printer_monthly_stats` y `printer_status_logs`. |
| **P4** | **Extensión satélite no invasiva en `sai`** | Las nuevas entidades de control de papel, accesorios `PF-1100`, Job Accounting y auditoría viven en tablas satélite con prefijo `print_control_*` y RLS habilitado, sin alterar contratos consumidos por SAI (Laravel), PARSmart, Bitácora Informática o Toma de Inventario. |
| **P5** | **Humano en el ciclo para auditoría y sanciones** | El motor de auditoría emite alertas informativas basadas en reglas explicables y conciliación matemática de cajas/contadores. **Queda estrictamente prohibido generar sanciones automáticas, actas automáticas o acusaciones concluyentes generadas por IA/heurísticas.** |
| **P6** | **Privacidad por diseño (solo metadatos, LGPDPPSO)** | El sistema captura únicamente metadatos operativos (`expediente`, fecha/hora, equipo, tipo copia/impresión, páginas y nombre truncado de archivo cuando exista). **Nunca intercepta, almacena ni aplica OCR al contenido de documentos impresos** (protección de nóminas, CURPs y oficios institucionales). |
| **P7** | **Aislamiento por Unidad Operativa en notificaciones** | Cada Enlace Informático (o equipo de informáticos de una U.O.) recibe exclusivamente las alertas y reportes bisemanales de las Unidades Operativas bajo su responsabilidad, resueltos dinámicamente desde `sai`. |
| **P8** | **Respeto a la sesión Admin única de Kyocera** | Kyocera Command Center RX permite una sola sesión Admin simultánea por equipo. Todo cliente CCRX debe serializar acceso mediante bloqueo exclusivo por IP (*per-IP mutex*), ejecutar `authLogout` en `finally` y jamás bloquear soporte técnico en campo. |
| **P9** | **Seguridad en despacho automático (`DRY_RUN` + Idempotencia)** | Todo flujo de envío de correo masivo u oficial opera con `DRY_RUN=true` por defecto en desarrollo/pruebas y valida clave de idempotencia en base de datos antes de despachar, registrando `message_id` y `SHA-256` del PDF adjunto. |

---

## 2. Propiedad de Datos en Supabase `sai`

| Conjunto de tablas | Propietario | Regla para SMIAB |
|--------------------|-------------|------------------|
| `assets`, `asset_network_interfaces`, `asset_assignments`, `employees`, `departments`, `units`, `regions`, `suppliers` | SAI Core (Laravel) | Lectura operativa. **No sobrescribir `assets.marca/modelo/serie` silenciosamente** desde barridos SNMP sin validación explícita de unidad y registro de auditoría. |
| `unit_technicians`, `users` | SAI Core / Administración | Lectura para resolver responsables informáticos por Unidad Operativa (soporta relación `N:M` cuando un informático atiende 2+ unidades como Jalisco + Colima, o cuando una unidad tiene 2+ informáticos como Valles Centrales). |
| `printers`, `printer_monthly_stats`, `printer_status_logs`, `printer_toner_changes`, `alerts` | SMIAB Telemetry | Lectura/escritura filtrada estrictamente por `assets.estado <> 'BAJA'` y por `unit_id` en alcance. |
| `print_control_*` | SMIAB Paper & Audit (Fase 2+) | Lectura/escritura completa con RLS habilitado y migraciones SQL versionadas. |
| `inventario_maestro`, `empleados`, `capturas*`, `tramites_cuentas`, `bitacora_informatica.*` | Aplicativos hermanos | **Intocables** desde SMIAB. |

---

## 3. Gobernanza de Seguridad y Credenciales

1. **Cero secretos en Git:** `.env`, claves `SUPABASE_SERVICE_ROLE_KEY`, cadenas `DATABASE_URL`, contraseñas SMTP y credenciales Kyocera jamás se confirman en el repositorio.
2. **Credenciales Kyocera homologadas:** Los equipos `ECOSYS MA4000wifx` utilizan `Admin` / `<Serie SNMP>` derivada en memoria al vuelo, nunca guardada en texto plano en logs ni base de datos.
3. **Separación de canales de correo:**
   - **Alertas internas de auditoría bisemanal:** remitente dedicado configurado por entorno (ej. `diconsaparsmart@gmail.com` o SMTP institucional), dirigido exclusivamente a los informáticos de cada Unidad Operativa.
   - **Despacho oficial de formatos PDF a Mesa de Servicio y SIT:** canal SMTP autenticado con validación previa de entregabilidad (SPF/DMARC) y registro en `print_control_dispatch_log`.

---

## 4. Gobernanza de Repositorio, Ramas y Cambios

### Estrategia de ramas en `GabrielJQ/SMIAB`
- `main` es la rama de producción (dic 2026 incluye Fases 0–4 nacionales). Evitar pushes experimentales directos; preferir PR.
- Desarrollo en ramas `feat|fix|docs/<alcance>` desde `main`, con tags de rollback (`backup/pre-*`) antes de cambios grandes.
- Integración vía **Pull Request** con pruebas (`npm test` backend + frontend) y verificación de compatibilidad con Oaxaca.

### Política de ADRs y Niveles de Riesgo
- Cualquier decisión que impacte esquema de `sai`, barrido SNMP, acceso multi-unidad, protocolo Kyocera CCRX, conciliación de papel o despacho de correos exige un **ADR en `docs/ADRs/`**.
- **Riesgo Alto:** migraciones DDL, escritura sobre tablas Core de `sai`, cambios en `SnmpService` / autenticación JWT / envío de correos externos. Requiere pruebas automatizadas + verificación independiente + prueba en `DRY_RUN`.
- **Riesgo Medio:** nuevos endpoints, cálculos de conciliación, generación de PDF y pantallas Next.js. Requiere pruebas unitarias determinísticas (Jest / Vitest).
- **Riesgo Pasivo:** documentación y diagramas. Requiere verificación estructural y de enlaces sin roturas.
