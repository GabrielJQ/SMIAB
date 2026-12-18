# Guía Rápida de Campo — Kyocera Job Accounting por Expediente (1 Página)

**Aplica a:** Flota homologada nacional **Kyocera ECOSYS MA4000wifx** (Oficio `ALIMENTACIÓN/UAF/GS/SIT/553/2026` · [ADR-004](./ADRs/ADR-004-job-accounting-by-employee-number.md)).

---

## 1. Endurecimiento Obligatorio en la Multifuncional (Enlace Informático)

Antes de habilitar la sede piloto, verificar en Command Center RX (`https://<IP-MFP>`):

1. **Job Accounting activo:** `Management Settings → Job Accounting → Local Job Accounting = On`.
2. **Rechazo de trabajos sin código (cierre hueco H4):** `Unknown ID Job = Reject` para **Impresión, Copia y USB**.
3. **Deshabilitar Wi-Fi Direct (cierre hueco H4):** `Network Settings → Wi-Fi Direct = Off`.
4. **Aprovisionamiento segmentado (`<= 100` cuentas):** cargar únicamente los empleados `Activo` de la sede/departamento + cuentas de soporte de la U.O. + 1 cuenta `VISITANTE_CONTROLADO` (`99999999`, cuota baja `150` págs).
5. **Cerrar sesión Admin:** presionar siempre **Logout** al terminar para no bloquear la sesión única de Kyocera.

---

## 2. Configuración del Driver Windows en PC del Usuario (2 minutos)

### A. Equipo de cómputo personal (1 usuario)
1. Abrir **Panel de control → Dispositivos e impresoras** → clic derecho en **Kyocera ECOSYS MA4000wifx** → **Preferencias de impresión**.
2. Ir a la pestaña **Trabajo (Job)** → activar **Contabilidad de trabajos (Job Accounting)**.
3. Seleccionar **Usar ID de cuenta específico (Use specific account ID)** e ingresar su **número de empleado (`expediente`, 4–5 dígitos)**.
4. Clic en **Aplicar → Aceptar**. A partir de ese momento el usuario imprime normalmente sin volver a escribir su código.

### B. Equipo de cómputo compartido (bodega / mostrador)
1. En **Preferencias de impresión → Trabajo → Contabilidad de trabajos**, seleccionar **Solicitar ID de cuenta (Prompt for account ID)**.
2. Cada persona ingresará su propio `expediente` al enviar un trabajo (cierre hueco **H1**).

### C. Fotocopias directas en panel de la MFP
1. Al presionar **Copiar**, la pantalla pedirá **ID de cuenta**.
2. Teclear el **número de empleado (`expediente`)** → **Iniciar sesión** → realizar copias → presionar **Cerrar sesión** al terminar.

---

## 3. Reglas de Privacidad y Uso Responsable
- El sistema registra únicamente **metadatos** (`expediente`, fecha/hora, páginas y nombre truncado del archivo). **Nunca captura ni almacena el contenido de documentos** ([Constitución P6](./CONSTITUTION.md)).
- El `expediente` es personal e intransferible. Para visitantes o auditores temporales se utiliza exclusivamente la cuenta `VISITANTE_CONTROLADO` autorizada por el Jefe de Almacén o Enlace Informático.
