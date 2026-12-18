import { Injectable, Logger, InternalServerErrorException } from '@nestjs/common';
import { MailerService } from '@nestjs-modules/mailer';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import puppeteer, { Page } from 'puppeteer';
import pLimit from 'p-limit';
import * as snmp from 'net-snmp';
import { Printer } from '../../printers/entities/printer.entity';
import { MEXICO_CITY_TZ } from '../../../common/utils/mexico-time';

/**
 * Servicio encargado de la generación de reportes visuales y envío de correos institucionales.
 * Utiliza Puppeteer para capturar evidencia visual del estado de las impresoras (Visual Scraping)
 * y garantiza la estabilidad del sistema mediante el procesamiento serial de tareas.
 * 
 * @class ReportService
 */
/**
 * @class ReportService
 * @description Servicio de alto nivel encargado de la orquestación de reportes visuales y notificaciones institucionales.
 * Utiliza Puppeteer para el "Visual Scraping" del estado de las impresoras y Mailer para el despacho de correos.
 * El servicio garantiza la estabilidad operativa mediante una arquitectura de embudo para el manejo de RAM.
 */
@Injectable()
export class ReportsConsumablesService {
  private readonly logger = new Logger(ReportsConsumablesService.name);

  /**
   * Colas separadas: el envío manual (HTTP/toast) no debe esperar detrás del
   * backlog automático de TONER_LOW (medido ~23 s/correo; 9 equipos bajos
   * encolados en serie superan fácil el timeout del front de 120 s).
   * Cada cola sigue siendo 1 Chrome a la vez; como máximo 2 en paralelo.
   */
  private readonly manualLimit = pLimit(1);
  private readonly autoLimit = pLimit(1);

  private escapeHtml(value: unknown): string {
    return String(value ?? 'N/D')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /**
   * Lee los datos de red que aparecen en la página de estado física.
   * Si el equipo no responde, el PDF se genera igualmente con los datos disponibles.
   */
  private readNetworkStatus(ip: string): Promise<{
    subnetMask: string;
    gateway: string;
    hostname: string;
  }> {
    return new Promise((resolve) => {
      const fallback = {
        subnetMask: 'N/D',
        gateway: 'N/D',
        hostname: 'N/D',
      };
      const community =
        this.configService.get<string>('SNMP_COMMUNITY') || 'public';
      const session = snmp.createSession(ip, community, {
        version: snmp.Version2c,
        timeout: 3000,
        retries: 1,
      });
      const oids = [
        `1.3.6.1.2.1.4.20.1.3.${ip}`,
        '1.3.6.1.2.1.4.21.1.7.0.0.0.0',
        '1.3.6.1.2.1.1.5.0',
      ];

      session.get(oids, (error, varbinds) => {
        session.close();
        if (error || !varbinds) return resolve(fallback);

        const valueAt = (index: number) => {
          const varbind = varbinds[index];
          if (!varbind || snmp.isVarbindError(varbind) || varbind.value == null) {
            return 'N/D';
          }
          const value = varbind.value.toString().trim();
          return value || 'N/D';
        };

        resolve({
          subnetMask: valueAt(0),
          gateway: valueAt(1),
          hostname: valueAt(2),
        });
      });
    });
  }

  private buildStatusPageHtml(
    printer: Printer,
    data: Record<string, string>,
    network: { subnetMask: string; gateway: string; hostname: string },
  ): string {
    const value = (input: unknown) => this.escapeHtml(input);
    const isKyocera = data.marca.toLowerCase().includes('kyocera');
    const status = printer.printerStatus?.toLowerCase() === 'online' ? 'EN LÍNEA' : 'SIN RESPUESTA';
    const readAt = printer.lastReadAt
      ? new Intl.DateTimeFormat('es-MX', {
          timeZone: MEXICO_CITY_TZ,
          dateStyle: 'medium',
          timeStyle: 'medium',
        }).format(printer.lastReadAt)
      : 'N/D';
    const generatedAt = new Intl.DateTimeFormat('es-MX', {
      timeZone: MEXICO_CITY_TZ,
      dateStyle: 'medium',
      timeStyle: 'medium',
    }).format(new Date());
    const supplyValue = (level: number, supported = true) =>
      supported && Number.isFinite(level) ? `${level}%` : 'N/D';

    const rows = (items: Array<[string, unknown]>) =>
      items
        .map(
          ([label, field]) =>
            `<tr><td class="label">${value(label)}</td><td>${value(field)}</td></tr>`,
        )
        .join('');

    return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #222; font-family: Arial, Helvetica, sans-serif; font-size: 10px; }
    header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #333; padding-bottom: 10px; }
    h1 { margin: 0; font-size: 25px; font-weight: 700; }
    .model { margin-top: 3px; font-size: 17px; color: #555; }
    .brand { font-size: 20px; font-weight: 700; letter-spacing: 1px; text-align: right; }
    .meta { margin-top: 4px; color: #555; line-height: 1.4; text-align: right; }
    .notice { margin: 10px 0; padding: 7px 9px; background: #f2f2f2; border-left: 4px solid #555; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 14px; }
    section { break-inside: avoid; }
    h2 { margin: 0; padding: 6px 8px; background: #dedede; border: 1px solid #777; font-size: 11px; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 4px 6px; border: 1px solid #aaa; vertical-align: top; }
    td.label { width: 48%; font-weight: 700; background: #f7f7f7; }
    .toner { margin-top: 12px; border: 1px solid #777; padding: 10px; }
    .toner-title { display: flex; justify-content: space-between; font-weight: 700; margin-bottom: 6px; }
    .bar { height: 18px; border: 1px solid #333; padding: 2px; }
    .bar-fill { height: 100%; background: #333; width: ${Math.max(0, Math.min(100, printer.tonerLvl || 0))}%; }
    footer { margin-top: 12px; padding-top: 8px; border-top: 1px solid #999; color: #666; font-size: 8px; text-align: center; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>Página de estado</h1>
      <div class="model">${value(data.modelo)}</div>
    </div>
    <div>
      <div class="brand">${value(data.marca)}</div>
      <div class="meta">Serie: ${value(data.serie)}<br>Activo: ${value(printer.assetId)}</div>
    </div>
  </header>

  <div class="notice">
    Hoja de estado digital generada por SMIAB con la última telemetría disponible.
    Fecha de generación: <strong>${value(generatedAt)}</strong>.
  </div>

  <div class="grid">
    <section>
      <h2>Identificación del equipo</h2>
      <table>${rows([
        ['Nombre', printer.namePrinter],
        ['Marca', data.marca],
        ['Modelo', data.modelo],
        ['Número de serie', data.serie],
        ['Estado', status],
        ['Última lectura SNMP', readAt],
      ])}</table>
    </section>

    <section>
      <h2>Configuración de red</h2>
      <table>${rows([
        ['Dirección IPv4', data.ip],
        ['Máscara de subred', network.subnetMask],
        ['Gateway predeterminado', network.gateway],
        ['Nombre de host', network.hostname],
        ['Protocolo de monitoreo', 'SNMP v2c'],
      ])}</table>
    </section>

    <section>
      <h2>Contadores</h2>
      <table>${rows([
        ['Total de páginas', printer.totalPagesPrinted || '0'],
        ['Páginas de impresión', printer.printOnlyPages || '0'],
        ['Páginas de copia', printer.copyPages || '0'],
      ])}</table>
    </section>

    <section>
      <h2>Consumibles</h2>
      <table>${rows([
        ['Tóner negro', supplyValue(printer.tonerLvl)],
        ['Unidad de imagen', supplyValue(printer.uniImgLvl, !isKyocera)],
        ['Kit de mantenimiento', supplyValue(printer.kitMttnceLvl, !isKyocera)],
      ])}</table>
    </section>

    <section>
      <h2>Ubicación y responsable</h2>
      <table>${rows([
        ['Centro de trabajo', data.centro_trabajo],
        ['Unidad / adscripción', data.adscripcion],
        ['Área', data.area],
        ['Dirección', data.direccion],
        ['Resguardante', data.resguardante],
      ])}</table>
    </section>

    <section>
      <h2>Solicitud</h2>
      <table>${rows([
        ['Tipo', 'Solicitud de tóner'],
        ['Destinatario', data.destinatario],
        ['Correo del resguardante', data.email],
      ])}</table>
    </section>
  </div>

  <div class="toner">
    <div class="toner-title"><span>Indicador de tóner negro</span><span>${value(supplyValue(printer.tonerLvl))}</span></div>
    <div class="bar"><div class="bar-fill"></div></div>
  </div>

  <footer>
    Este documento no es una impresión interna del fabricante. Es un equivalente digital generado
    automáticamente por SMIAB a partir de SNMP y del inventario institucional.
  </footer>
</body>
</html>`;
  }


  constructor(
    private readonly mailerService: MailerService,
    private readonly configService: ConfigService,
    @InjectRepository(Printer)
    private readonly printerRepository: Repository<Printer>,
    private readonly eventEmitter: EventEmitter2,
  ) { }

  /**
   * Espera a que el panel web (EWS) de la impresora termine de pintar sus datos.
   *
   * Estos paneles sirven primero el esqueleto de la página y rellenan los valores por
   * AJAX, así que `networkidle2` se resuelve cuando aún no hay datos; a la vez muchos
   * equipos refrescan el estado con sondeos periódicos, por lo que `networkidle0` nunca
   * se alcanzaría. Se mide entonces el texto visible de todos los marcos hasta que deja
   * de crecer, criterio independiente del idioma en que esté configurada la impresora.
   *
   * @returns `true` si se detectaron datos pintados antes de agotar el tiempo límite.
   */
  private async waitForPanelRender(page: Page): Promise<boolean> {
    // Las Kyocera con <frameset> tardan ~48 s en poblar todos sus marcos, muy por
    // encima de las Lexmark (~2 s), de ahí un límite holgado: la espera real termina
    // en cuanto el contenido se estabiliza, no al agotarse este tiempo.
    const timeoutMs = Number(
      this.configService.get<string>('PRINTER_PANEL_RENDER_TIMEOUT_MS') ??
      90000,
    );
    const deadline = Date.now() + timeoutMs;
    const minTextLength = 120;
    const requiredStableChecks = 3;

    let lastLength = -1;
    let stableChecks = 0;

    while (Date.now() < deadline) {
      const snapshot = await this.readFramesSnapshot(page);

      // Un panel que solo pintó su fondo tiene muy poco texto y ningún número;
      // los niveles y contadores siempre aportan dígitos.
      const hasData =
        snapshot.text.length >= minTextLength && /\d/.test(snapshot.text);

      if (hasData && snapshot.pendingImages === 0) {
        stableChecks =
          snapshot.text.length === lastLength ? stableChecks + 1 : 0;

        if (stableChecks >= requiredStableChecks) {
          this.logger.log(
            `Panel renderizado y estable (${snapshot.text.length} caracteres visibles).`,
          );
          await this.settleAnimations(page);
          return true;
        }
      } else {
        stableChecks = 0;
      }

      lastLength = snapshot.text.length;
      await new Promise((resolve) => setTimeout(resolve, 750));
    }

    return false;
  }

  /**
   * Mide el contenido visible de la página y de todos sus marcos. Kyocera expone su
   * panel dentro de un <frameset>, por lo que el body principal siempre está vacío.
   */
  private async readFramesSnapshot(
    page: Page,
  ): Promise<{ text: string; pendingImages: number }> {
    let text = '';
    let pendingImages = 0;

    for (const frame of page.frames()) {
      try {
        const frameData = await frame.evaluate(() => {
          if (document.readyState === 'loading' || !document.body) {
            return { text: '', pendingImages: 1 };
          }

          return {
            text: document.body.innerText.replace(/\s+/g, ' ').trim(),
            pendingImages: Array.from(document.images).filter(
              (image) => !image.complete,
            ).length,
          };
        });

        text += frameData.text;
        pendingImages += frameData.pendingImages;
      } catch {
        // El marco se recargó y su contexto de ejecución fue destruido:
        // se cuenta como pendiente y se vuelve a medir en la siguiente vuelta.
        pendingImages += 1;
      }
    }

    return { text, pendingImages };
  }

  /**
   * Último margen antes de capturar: tipografías cargadas y transiciones CSS
   * terminadas, ya que las barras de nivel de tóner se animan partiendo de cero.
   */
  private async settleAnimations(page: Page): Promise<void> {
    try {
      await page.evaluate(async () => {
        await document.fonts?.ready;
      });
    } catch {
      // El panel no soporta FontFaceSet; basta con la espera fija posterior.
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  /**
   * Genera y envía una solicitud de consumibles vía correo electrónico.
   * El proceso incluye la recuperación de datos relacionales, captura de pantalla del panel
   * de la impresora (vía Puppeteer) y el envío de un correo con formato institucional.
   * 
   * @param {string} printerId - ID único de la impresora (Asset ID).
   * @param {string} printerIp - Dirección IP para acceder al panel web.
   * @param {string} userEmail - Correo electrónico del destinatario.
   * @returns {Promise<void>}
   * @throws {InternalServerErrorException} Si hay errores en la conexión o procesamiento.
   * @memberof ReportService
   */
  /**
   * @method sendConsumableRequest
   * @description Dispara el flujo de solicitud de insumos. Realiza un SQL Join complejo para obtener
   * datos del resguardante, genera una evidencia visual (Screenshot) vía Puppeteer y despacha
   * un correo HTML con recursos incrustados (CID).
   * 
   * @param {string} printerId - UUID/AssetID de la impresora para el Join de datos.
   * @param {string} printerIp - IP de red para el acceso al panel web del dispositivo.
   * @param {string} userEmail - Destinatario final de la gestión administrativa.
   * @returns {Promise<void>}
   * @protected_by p-limit(1) - Protección de memoria para prevenir desbordamientos de RAM (OOM).
   */
  /**
   * Encola en segundo plano (alertas automáticas). No espera al SMTP.
   * Usa cola `auto` para no bloquear el botón manual del dashboard.
   */
  async enqueueConsumableRequest(printerId: string, printerIp: string, userEmail: string) {
    this.logger.log(`Encolando solicitud de consumibles para ${printerId}...`);
    this.autoLimit(() =>
      this.runConsumableRequest({ printerId, printerIp, userEmail, lane: 'auto' }),
    ).catch((error) => {
      this.logger.error(
        `Fallo envío encolado de consumibles (${printerId}): ${error?.message || error}`,
      );
    });
    return {
      success: true,
      message: 'Solicitud recibida. El correo se enviará en breve.',
    };
  }

  /**
   * Ejecuta captura + envío y resuelve cuando el correo ya se despachó por SMTP.
   * Usado por el endpoint manual para que el toast del frontend sea real.
   */
  async sendConsumableRequest(printerId: string, printerIp: string, userEmail: string) {
    return this.manualLimit(() =>
      this.runConsumableRequest({ printerId, printerIp, userEmail, lane: 'manual' }),
    );
  }

  @OnEvent('report.consumable.requested', { async: true })
  private async processConsumableRequestEvent(payload: {
    printerId: string;
    printerIp: string;
    userEmail: string;
  }) {
    return this.autoLimit(() =>
      this.runConsumableRequest({ ...payload, lane: 'auto' }),
    );
  }

  private async runConsumableRequest(payload: {
    printerId: string;
    printerIp: string;
    userEmail: string;
    lane: 'manual' | 'auto';
  }) {
    const { printerId, printerIp, userEmail, lane } = payload;
    const startedAt = Date.now();
    const mark = (step: string) => {
      this.logger.log(
        `[consumables/${lane}] ${printerId} +${Date.now() - startedAt}ms — ${step}`,
      );
    };

    try {
      mark(`inicio (${printerIp} → ${userEmail})`);

      // 1. Obtener información detallada de la impresora y su resguardante vigente (is_current = true)
      const printer = await this.printerRepository
        .createQueryBuilder('printer')
        .leftJoinAndSelect('printer.asset', 'asset')
        .leftJoinAndSelect('asset.assignments', 'assignment', 'assignment.is_current = true')
        .leftJoinAndSelect('assignment.employee', 'employee')
        .leftJoinAndSelect('employee.department', 'employeeDepartment')
        .leftJoinAndSelect('employeeDepartment.address', 'employeeDepartmentAddress')
        .leftJoinAndSelect('printer.department', 'department')
        .leftJoinAndSelect('department.address', 'departmentAddress')
        .leftJoinAndSelect('department.unit', 'departmentUnit')
        .where('printer.assetId = :printerId', { printerId })
        .getOne();

      if (!printer) {
        throw new InternalServerErrorException(`No se encontró la impresora con ID ${printerId}`);
      }

      const asset = printer.asset;
      const assignment =
        asset?.assignments?.find((item) => item.isCurrent !== false) ||
        (asset?.currentAssignment?.isCurrent !== false ? asset?.currentAssignment : undefined);
      const employee = assignment?.employee;
      
      // Priorizar el departamento físico de la impresora (Tesoreria) 
      // sobre el departamento del resguardante (Informatica).
      const dept = printer.department || employee?.department;
      const address = dept?.address;

      // Mapeo de datos para la plantilla (con valores por defecto "N/A")
      const data = {
        marca: asset?.marca || 'N/A',
        modelo: asset?.modelo || 'N/A',
        serie: asset?.serie || 'N/A',
        ip: printer.ipPrinter || printerIp,
        resguardante: employee ? `${employee.nombre} ${employee.apellido_pat} ${employee.apellido_mat}`.trim() : 'N/A',
        email: employee?.email || 'N/A',
        centro_trabajo: 'ALIMENTACION PARA EL BIENESTAR', // Siempre este valor según el usuario
        direccion: address ? `${address.calle}, ${address.colonia}, ${address.municipio}, CP ${address.cp}` : 'N/A',
        piso: 'N/A',
        adscripcion: dept?.areanom || 'N/A',
        area: dept?.areanom || 'N/A',
        puesto: employee?.puesto || 'N/A',
        telefono: employee?.telefono || 'N/A',
        extension: employee?.extension || 'N/A',
        horario: 'de 8:00 a.m. a 4:00 p.m.', // Formato exacto de la imagen
        destinatario: userEmail,
      };

      const snmpMode = this.configService.get<string>('SNMP_MODE', 'simulation');
      let screenshot: Buffer | undefined;
      let statusPagePdf: Buffer | undefined;
      let renderValidated = false;
      const networkStatus = await this.readNetworkStatus(data.ip);
      mark(`SNMP red listo`);

      // Chrome del sistema: en producción (PM2/root) el cache de Puppeteer suele
      // no existir y `launch()` revienta antes de sendMail.
      const executablePath =
        this.configService.get<string>('PUPPETEER_EXECUTABLE_PATH') ||
        '/usr/bin/google-chrome';

      let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;
      try {
        // acceptInsecureCerts: MA4000wifx fuerza HTTP→HTTPS con cert autofirmado.
        browser = await puppeteer.launch({
          headless: true,
          executablePath,
          acceptInsecureCerts: true,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--ignore-certificate-errors',
          ],
        });
        mark('Chrome launch');

        const page = await browser.newPage();

        // Ajustamos un viewport fijo (resolución de pantalla) para evitar que
        // la propiedad fullPage calcule un alto 0 en interfaces con <frameset>.
        await page.setViewport({ width: 1024, height: 768 });

        // Sin caché, para que los reintentos vuelvan a pedir los datos al equipo
        // en lugar de repintar la versión vacía que ya quedó almacenada.
        await page.setCacheEnabled(false);

        if (snmpMode === 'simulation') {
          this.logger.log(`Modo simulación activo para IP: ${printerIp}`);
          await page.setContent(`
            <div style="background:#eee; height:100vh; padding:50px; font-family:sans-serif;">
              <h1 style="color: #333;">Panel Simulado - SMIAB</h1>
              <div style="background: white; padding: 20px; border-radius: 8px; border: 1px solid #ccc;">
                <h2>Información de Impresora</h2>
                <p><strong>ID:</strong> ${printerId}</p>
                <p><strong>IP:</strong> ${printerIp}</p>
                <p><strong>Estado:</strong> En línea (Simulado)</p>
                <div style="margin-top: 20px; height: 100px; background: #eef; border: 1px dashed #99f; display: flex; align-items: center; justify-content: center;">
                  Imagen representativa del panel de control
                </div>
              </div>
            </div>
          `);
          renderValidated = true;
        } else {
          const isKyocera = (data.marca || '')
            .toLowerCase()
            .includes('kyocera');
          // MA4000wifx exige HTTPS; M3145/Lexmark suelen responder en HTTP.
          // Probamos el protocolo preferido y caemos al alterno si falla.
          const panelUrls = isKyocera
            ? [`https://${printerIp}/`, `http://${printerIp}/`]
            : [`http://${printerIp}/`, `https://${printerIp}/`];

          // Auto: menos reintentos; el PDF SNMP basta y no debe saturar la cola.
          const maxAttempts = lane === 'auto' ? 1 : 2;

          for (
            let attempt = 1;
            attempt <= maxAttempts && !renderValidated;
            attempt++
          ) {
            const panelUrl = panelUrls[(attempt - 1) % panelUrls.length];
            try {
              mark(`goto ${panelUrl} (intento ${attempt}/${maxAttempts})`);

              await page.goto(panelUrl, {
                timeout: lane === 'auto' ? 20000 : 30000,
                waitUntil: 'networkidle2',
              });
              mark(`goto ok intento ${attempt}`);

              renderValidated = await this.waitForPanelRender(page);
              mark(
                `panel ${renderValidated ? 'estable' : 'sin datos'} intento ${attempt}`,
              );

              if (!renderValidated) {
                this.logger.warn(
                  `El panel de ${printerIp} sigue sin datos pintados al agotarse el tiempo límite (intento ${attempt}/${maxAttempts}).`,
                );
              }
            } catch (error) {
              this.logger.warn(
                `Error de red en intento ${attempt}: ${error.message}`,
              );

              if (attempt === maxAttempts) {
                // No abortar el correo: el PDF de estado SNMP sigue siendo útil.
                this.logger.error(
                  `Agotados los intentos para cargar la interfaz de ${printerIp}; se envía el correo sin captura del panel.`,
                );
              }
            }
          }
        }

        // Solo se captura cuando hay datos pintados: adjuntar una imagen en blanco
        // es peor que no adjuntarla, porque el PDF de la página de estado ya lleva
        // los niveles y contadores leídos por SNMP.
        if (renderValidated) {
          if (data.marca && data.marca.toLowerCase().includes('kyocera')) {
            // Kyocera usa framesets que rompen el cálculo de fullPage en Puppeteer,
            // por lo que capturamos solo el Viewport fijo (1024x768).
            screenshot = (await page.screenshot()) as Buffer;
          } else {
            // Lexmark y otras marcas no usan framesets y suelen ser más largas verticalmente.
            // fullPage: true emula un scroll perfecto para capturar todo el panel hacia abajo.
            screenshot = (await page.screenshot({ fullPage: true })) as Buffer;
          }
        } else {
          this.logger.error(
            `No se pudo capturar el panel de ${printerIp}; el correo se envía solo con la página de estado en PDF.`,
          );
        }

        // Hoja de estado digital en PDF, inspirada en la página física del fabricante.
        // Se genera en una página separada para no alterar la captura del panel web.
        const statusPage = await browser.newPage();
        try {
          await statusPage.setContent(
            this.buildStatusPageHtml(printer, data, networkStatus),
            { waitUntil: 'domcontentloaded' },
          );
          statusPagePdf = Buffer.from(
            await statusPage.pdf({
              format: 'A4',
              printBackground: true,
              preferCSSPageSize: true,
            }),
          );
        } finally {
          await statusPage.close();
        }
      } catch (visualError) {
        this.logger.error(
          `No se pudo generar evidencia visual para ${printerIp}: ${visualError?.message || visualError}. Se envía el correo igual.`,
        );
      } finally {
        if (browser) {
          try {
            await browser.close();
          } catch {
            /* ignore */
          }
        }
      }

      const attachments: Array<{
        filename: string;
        content: Buffer;
        cid?: string;
        contentType?: string;
      }> = [];

      if (screenshot) {
        attachments.push({
          filename: 'reporte_consumibles.png',
          content: screenshot,
          cid: 'screenshot',
        });
      }

      if (statusPagePdf) {
        attachments.push({
          filename: `pagina_estado_${printer.assetId}.pdf`,
          content: statusPagePdf,
          contentType: 'application/pdf',
        });
      }

      await this.mailerService.sendMail({
        to: userEmail,
        subject: `Solicitud de Consumibles - ${data.marca} ${data.modelo} - ${data.serie}`,
        html: `
            <div style="font-family: Arial, sans-serif; color: #000; max-width: 850px; margin: 0 auto; border: 1px solid #eaeaea; padding: 20px; box-shadow: 0 4px 6px rgba(0,0,0,0.05);">
              
              <!-- Mensaje Dinámico Superior -->
              <p style="margin-bottom: 20px; font-size: 15px;">
                Solicito el tóner para la impresora <strong>${data.marca}</strong> del <strong>${dept?.tipo || 'sitio'} ${dept?.areanom || ''}</strong> de <strong>${address?.municipio || 'N/A'}</strong>, se anexa formato y evidencia del porcentaje de tóner restante.
              </p>

              <div style="border: 1px solid #000;">
                <!-- Sección: Equipo -->
              <div style="background-color: #d9d9d9; padding: 5px 10px; font-weight: bold; border-bottom: 1px solid #000; font-style: italic;">
                Equipo:
              </div>
              <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                  <td style="width: 35%; padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">N° Serie:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.serie}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">I.P.:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.ip}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Marca:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.marca}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Modelo:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.modelo}</td>
                </tr>
              </table>

              <!-- Sección: Datos del Usuario -->
              <div style="background-color: #d9d9d9; padding: 5px 10px; font-weight: bold; border-bottom: 1px solid #000; border-top: 1px solid #000; font-style: italic;">
                Datos del Usuario:
              </div>
              <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                  <td style="width: 35%; padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Solicitud o Falla:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">Solicitud de tóner</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Usuario:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.resguardante}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Correo:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; color: #0000EE; text-decoration: underline;">${data.email}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Centro de Trabajo:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.centro_trabajo}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Dirección o Ubicación:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.direccion}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Piso:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.piso}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Adscripción:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.adscripcion}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Área o Departamento:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.area}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Cargo o Puesto:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.puesto}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Teléfono:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.telefono}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Extensión:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.extension}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000; border-right: 1px solid #000;">Horario en que se encuentra al usuario:</td>
                  <td style="padding: 4px 10px; border-bottom: 1px solid #000;">${data.horario}</td>
                </tr>
              </table>

              <!-- Captura de Pantalla -->
              <div style="padding: 15px; text-align: center; border-top: 1px solid #000; background-color: #f9f9f9;">
                ${
                  screenshot
                    ? `<img src="cid:screenshot" alt="Panel de Impresora" style="max-width: 100%; height: auto; display: block; margin: 0 auto; border: 1px solid #ccc;" />`
                    : `<p style="margin: 0; font-size: 13px; color: #555;">No fue posible capturar el panel web de la impresora en este momento. Los niveles y contadores se detallan en la página de estado adjunta en PDF.</p>`
                }
              </div>
            </div>
          `,
        attachments,
      });

      mark(`SMTP ok → ${userEmail} (total ${Date.now() - startedAt}ms)`);
      return {
        success: true,
        message: `Correo enviado a ${userEmail}`,
      };
    } catch (error) {
      mark(`ERROR tras ${Date.now() - startedAt}ms: ${error?.message || error}`);
      throw error;
    }
  }
}
