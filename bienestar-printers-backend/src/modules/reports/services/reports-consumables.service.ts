import { Injectable, Logger, InternalServerErrorException } from '@nestjs/common';
import { MailerService } from '@nestjs-modules/mailer';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import puppeteer from 'puppeteer';
import pLimit from 'p-limit';
import * as snmp from 'net-snmp';
import { Printer } from '../../printers/entities/printer.entity';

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
   * @private
   * @property {pLimit.Limit} limit
   * @description Embudo de ejecución (Funnel) que limita a Puppeteer a una única instancia concurrente.
   * Debido a que cada instancia consume ~200MB de RAM, esta protección previene errores de "Out of Memory" (OOM)
   * si varios usuarios solicitan reportes simultáneamente.
   */
  private readonly limit = pLimit(1);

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
          timeZone: 'America/Mexico_City',
          dateStyle: 'medium',
          timeStyle: 'medium',
        }).format(printer.lastReadAt)
      : 'N/D';
    const generatedAt = new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City',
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
  async enqueueConsumableRequest(printerId: string, printerIp: string, userEmail: string) {
    this.logger.log(`Encolando solicitud de consumibles para ${printerId}...`);
    this.eventEmitter.emit('report.consumable.requested', { printerId, printerIp, userEmail });
    return { 
      success: true, 
      message: 'Solicitud encolada exitosamente. El correo será enviado en breve.' 
    };
  }

  @OnEvent('report.consumable.requested', { async: true })
  private async processConsumableRequestEvent(payload: { printerId: string, printerIp: string, userEmail: string }) {
    const { printerId, printerIp, userEmail } = payload;
    return this.limit(async () => {
      this.logger.log(`Iniciando solicitud de consumibles para impresora ${printerId} (${printerIp})`);

      // 1. Obtener información detallada de la impresora y su resguardante
      const printer = await this.printerRepository.findOne({
        where: { assetId: printerId },
        relations: [
          'asset',
          'asset.currentAssignment',
          'asset.currentAssignment.employee',
          'asset.currentAssignment.employee.department',
          'asset.currentAssignment.employee.department.address',
          'department',
          'department.address',
          'department.unit',
        ],
      });

      if (!printer) {
        throw new InternalServerErrorException(`No se encontró la impresora con ID ${printerId}`);
      }

      const asset = printer.asset;
      const assignment = asset?.currentAssignment;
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
      let screenshot: Buffer;
      let statusPagePdf: Buffer;
      const networkStatus = await this.readNetworkStatus(data.ip);

      const browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      });

      try {
        const page = await browser.newPage();

        // Ajustamos un viewport fijo (resolución de pantalla) para evitar que
        // la propiedad fullPage calcule un alto 0 en interfaces con <frameset>.
        await page.setViewport({ width: 1024, height: 768 });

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
        } else {
          let renderSuccess = false;
          let retries = 0;
          const maxRetries = 2; // Total de 3 intentos

          while (!renderSuccess && retries <= maxRetries) {
            try {
              this.logger.log(`Navegando a http://${printerIp}... (Intento ${retries + 1}/${maxRetries + 1})`);
              
              await page.goto(`http://${printerIp}`, {
                timeout: 30000,
                waitUntil: 'networkidle2',
              });

              this.logger.log('Esperando 15s para el renderizado del panel web...');
              await new Promise(resolve => setTimeout(resolve, 15000));

              // Auto-validación: Extraer el TEXTO VISIBLE de todos los iframes ocultos
              // Usamos innerText en lugar de content() para no engañarnos con los diccionarios JS ocultos.
              let visibleText = '';
              for (const frame of page.frames()) {
                try {
                  visibleText += await frame.evaluate(() => document.body ? document.body.innerText : '');
                } catch (e) {
                  // Ignorar errores de context destroyed si el frame se recargó
                }
              }

              // Buscar señales de que Knockout.js logró inyectar y pintar los datos VISUALMENTE
              // Agregamos palabras clave genéricas y de Lexmark ("Consumibles", "Reposo")
              const isLoaded = visibleText.includes('Estado del dispositivo') || 
                               visibleText.includes('Tóner') || 
                               visibleText.includes('Toner') || 
                               visibleText.includes('Preparado') || 
                               visibleText.includes('En reposo') ||
                               visibleText.includes('Consumibles') ||
                               visibleText.includes('Reposo');

              if (isLoaded) {
                renderSuccess = true;
                this.logger.log('Renderizado validado con éxito. Esperando 3s a que terminen las animaciones CSS de las barras...');
                await new Promise(resolve => setTimeout(resolve, 3000));
              } else {
                this.logger.warn(`Los marcos están en blanco o incompletos (falla interna de la impresora). Reintentando...`);
                retries++;
              }
            } catch (error) {
              this.logger.warn(`Error de red en intento ${retries + 1}: ${error.message}`);
              retries++;
              
              if (retries > maxRetries) {
                this.logger.error(`Agotados los intentos para cargar la interfaz de ${printerIp}.`);
                throw new InternalServerErrorException(`La impresora http://${printerIp} no responde o su interfaz está colapsada.`);
              }
            }
          }
        }

        // Captura inteligente dinámica según la marca (Opción C)
        if (data.marca && data.marca.toLowerCase().includes('kyocera')) {
          // Kyocera usa framesets que rompen el cálculo de fullPage en Puppeteer,
          // por lo que capturamos solo el Viewport fijo (1024x768).
          screenshot = (await page.screenshot()) as Buffer;
        } else {
          // Lexmark y otras marcas no usan framesets y suelen ser más largas verticalmente.
          // fullPage: true emula un scroll perfecto para capturar todo el panel hacia abajo.
          screenshot = (await page.screenshot({ fullPage: true })) as Buffer;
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
                <img src="cid:screenshot" alt="Panel de Impresora" style="max-width: 100%; height: auto; display: block; margin: 0 auto; border: 1px solid #ccc;" />
              </div>
            </div>
          `,
          attachments: [
            {
              filename: 'reporte_consumibles.png',
              content: screenshot,
              cid: 'screenshot',
            },
            {
              filename: `pagina_estado_${printer.assetId}.pdf`,
              content: statusPagePdf,
              contentType: 'application/pdf',
            },
          ],
        });

        this.logger.log(`Correo enviado exitosamente a ${userEmail}`);
      } finally {
        await browser.close();
      }
    });
  }
}
