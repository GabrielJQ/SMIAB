# ADR-001: Extender el Monorepo `SMIAB` (NestJS + Next.js) en Lugar de un Servicio Paralelo

- **Estado:** Aceptado (18 dic 2026)
- **Ámbito:** Arquitectura del ecosistema nacional SMIAB / SAI

---

## 1. Contexto

Al diseñar la automatización de control de impresiones, distribución de papel (Oficio 553/2026) y auditoría interna, existían dos activos previos:
1. **`automatitation_remoto_kyocera_2026`** (Python 3.11): utilidad portátil para migrar configuraciones hacia `Kyocera ECOSYS MA4000wifx` vía SNMP y Command Center RX (CCRX).
2. **`SMIAB`** (`GabrielJQ/SMIAB`, NestJS 11 + Next.js 16 + TypeORM + `net-snmp` + Puppeteer + Nodemailer + ExcelJS): microservicio **ya en producción en Oaxaca** integrado con Supabase `sai`, que ya recolecta contadores Kyocera/Lexmark, ejecuta cierre mensual automático, genera PDFs con Puppeteer, despacha correos y ofrece dashboard autenticado con SAI.

---

## 2. Decisión

1. **Consolidar toda la evolución nacional dentro de `SMIAB` (un único stack TypeScript: NestJS + Next.js):**
   - Aprovechar directamente `SnmpModule` (que ya incluye los OIDs privados de Kyocera para `totalPages`, `printOnly`, `copyOnly` y `toner`), `ReportsModule` (Puppeteer + ExcelJS), `MailerModule` (Nodemailer) y `AuthModule` (Supabase JWKS).
   - Evitar mantener dos recolectores SNMP en paralelo compitiendo por las mismas impresoras y escribiendo las mismas tablas de `sai`.
2. **Reutilizar el conocimiento de `automatitation_remoto_kyocera_2026` portando solo lo que `SMIAB` no tiene:**
   - El handshake HTTPS de Kyocera Command Center RX (warm-up de 3 pasos, CSRF `_pp.hiddenvalue`, pacing `>= 0.15s`, `Retry`, credencial `Admin` / `<Serie SNMP>` y `authLogout` obligatorio en `finally`) se portará a TypeScript en un módulo aislado `KyoceraAccountingModule` dentro de `bienestar-printers-backend`.
   - `automatitation_remoto_kyocera_2026` permanece como herramienta portátil de campo especializada en migración inicial de equipos nuevos.

---

## 3. Alternativas Consideradas

| Alternativa | Ventajas | Por qué se descartó |
|-------------|----------|---------------------|
| Crear un servicio nuevo en Python paralelo a SMIAB | Reutilización literal de `kyocera_ccrx.py` | Duplica el 70% de SMIAB (recolector SNMP, cron mensual, generador PDF, mailer, dashboard), obliga a operar dos runtimes (Node + Python) y genera condiciones de carrera sobre `printers` y `printer_monthly_stats`. |
| Mantener SMIAB solo para Oaxaca y otro aplicativo para Jalisco/Colima | Sin coordinación de ramas | Inviable para el objetivo **nacional**: fragmentaría reportes, soporte y mantenimiento en cada Unidad Operativa. |

---

## 4. Consecuencias

- **Positivas:** Una sola plataforma nacional mantenible; reutilización inmediata de ~70% de infraestructura productiva; experiencia unificada para todos los informáticos del país dentro del portal SMIAB/SAI.
- **Compromisos:** Antes de agregar los nuevos módulos de negocio (Fases 2–4), es obligatorio ejecutar la **Fase 1 de blindaje multi-unidad** ([ADR-002](./ADR-002-multi-unit-national-isolation-and-oaxaca-protection.md)) para garantizar cero impacto sobre Oaxaca.
