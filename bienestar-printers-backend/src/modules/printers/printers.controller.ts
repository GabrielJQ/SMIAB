import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Put,
  Delete,
  Patch,
  UseGuards,
  Query,
  DefaultValuePipe,
  ParseIntPipe,
  Res,
  Req,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import 'multer';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiOkResponse,
  ApiQuery,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';
import { SupabaseAuthGuard } from '../../auth/guards/supabase-auth.guard';
import { PrintersService } from './printers.service';
import { PrintersExcelService } from './printers-excel.service';
import { PrintersStatsService } from './printers-stats.service';
import { ReportsConsumablesService } from '../reports/services/reports-consumables.service';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { PrinterSummaryDto } from './dto/printer-summary.dto';
import { PrinterHistoryDto } from './dto/printer-history.dto';
import { PrinterYearlySummaryDto } from './dto/printer-yearly-summary.dto';
import { PrinterComparisonDto } from './dto/printer-comparison.dto';
import { UserJwtPayload } from '../../auth/interfaces/user-jwt.interface';

import { Roles } from '../../auth/decorators/roles.decorator';
import { RolesGuard } from '../../auth/guards/roles.guard';

import { SnmpService } from '../snmp/snmp.service';

/**
 * @class PrintersController
 * @description Punto de entrada para la gestión de impresoras. Expone endpoints para consulta,
 * estadísticas de consumo, reportes de insumos y sincronización SNMP.
 */
@ApiTags('Printers')
@Controller('printers')
@UseGuards(SupabaseAuthGuard, RolesGuard)
export class PrintersController {
  constructor(
    private readonly printersService: PrintersService,
    private readonly printersExcelService: PrintersExcelService,
    private readonly printersStatsService: PrintersStatsService,
    private readonly snmpService: SnmpService,
    private readonly reportsConsumablesService: ReportsConsumablesService,
  ) {}

  // ==========================================
  //  STATISTICS ENDPOINTS
  // ==========================================

  @ApiOperation({ summary: 'Subida masiva de historial mensual (Excel)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
        year: { type: 'string' },
        month: { type: 'string' },
      },
    },
  })
  /**
   * Procesa la subida masiva de contadores de impresión desde un archivo Excel.
   * Realiza un mapeo de datos y persiste los registros históricos (Upsert).
   * 
   * @param {UserJwtPayload} user - Usuario autenticado.
   * @param {Express.Multer.File} file - Archivo Excel procesado por Multer.
   * @param {string} year - Año de los registros.
   * @param {string} month - Mes de los registros.
   * @returns {Promise<any>} Resultado del procesamiento.
   * @memberof PrintersController
   */
  @Post('history/upload')
  @Roles('super_admin', 'admin', 'collaborator')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
      fileFilter: (_req, file, cb) => {
        const allowedMime = [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'application/octet-stream',
        ];
        const name = (file.originalname || '').toLowerCase();
        const okExt = name.endsWith('.xlsx') || name.endsWith('.xls');
        if (okExt && allowedMime.includes(file.mimetype)) {
          cb(null, true);
          return;
        }
        cb(
          new BadRequestException(
            'Solo se permiten archivos Excel (.xlsx / .xls) de hasta 5 MB',
          ) as any,
          false,
        );
      },
    }),
  )
  async uploadHistory(
    @CurrentUser('internal') user: UserJwtPayload,
    @UploadedFile() file: Express.Multer.File,
    @Body('year') year: string,
    @Body('month') month: string,
  ) {
    if (!file) {
      throw new BadRequestException('El archivo Excel es requerido');
    }
    if (!year || !month) {
      throw new BadRequestException('El año y mes son requeridos');
    }

    // Delegamos al servicio especializado de Excel
    return this.printersExcelService.processExcelHistory(
      file.buffer,
      parseInt(year),
      parseInt(month),
    );
  }

  @ApiOperation({
    summary: 'Descargar plantilla Excel personalizada para el año',
  })
  /**
   * @method downloadHistoryTemplate
   * @description Genera y entrega un archivo Excel pre-llenado con las IPs de las impresoras
   * de la unidad del usuario para facilitar la carga de historial.
   * @param {UserJwtPayload} user - Usuario autenticado.
   * @param {number} year - Año de la plantilla.
   * @param {Response} res - Objeto Express Response para el stream de descarga.
   */
  @Get('history/template/:year')
  async downloadHistoryTemplate(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('year', ParseIntPipe) year: number,
    @Res() res: any,
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');

    const buffer = await this.printersExcelService.getExcelTemplate(year, unitId);

    const fileName = `SMIAB_Plantilla_${year}.xlsx`;

    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Content-Length': buffer.length,
    });

    res.end(buffer);
  }

  @ApiOperation({
    summary: 'Obtener historial de impresiones de la unidad (Agregado)',
  })
  @ApiQuery({
    name: 'year',
    required: true,
    type: Number,
    description: 'Año seleccionado',
  })
  @ApiQuery({
    name: 'month',
    required: true,
    type: Number,
    description: 'Mes seleccionado',
  })
  @ApiOkResponse({
    description: 'Historial de unidad',
    type: [PrinterComparisonDto],
  })
  @Get('unit/history')
  async getUnitHistory(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('year') year: string,
    @Query('month') month: string,
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');

    return this.printersStatsService.getUnitHistory(
      unitId,
      parseInt(year || new Date().getFullYear().toString()),
      parseInt(month || (new Date().getMonth() + 1).toString()),
    );
  }

  @ApiOperation({
    summary:
      'Obtener el estado operativo de la unidad (Total, Online, Offline)',
  })
  @ApiOkResponse({ description: 'Estado Operativo' })
  @Get('unit/status')
  async getOperationalStatus(@CurrentUser('internal') user: UserJwtPayload) {
    const userUnitId = user.unitId || user.areaId;
    if (!userUnitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    return this.printersService.getOperationalStatus(userUnitId);
  }

  @ApiOperation({
    summary:
      'Obtener Consumo Global de Tóner de la unidad (12 meses por defecto)',
  })
  @ApiQuery({
    name: 'year',
    required: true,
    type: Number,
  })
  @ApiQuery({
    name: 'month',
    required: true,
    type: Number,
  })
  @ApiOkResponse({ description: 'Estadísticas de tóner' })
  @Get('unit/toner-stats')
  async getUnitTonerStats(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('year') year: string,
    @Query('month') month: string,
  ) {
    const userUnitId = user.unitId || user.areaId;
    if (!userUnitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');

    return this.printersStatsService.getUnitTonerStats(
      userUnitId,
      parseInt(year || new Date().getFullYear().toString()),
      parseInt(month || (new Date().getMonth() + 1).toString()),
    );
  }

  @ApiOperation({
    summary:
      'Obtener top 5 consumidores combinados (Impresiones + Tóner) en tiempo real',
  })
  @ApiOkResponse({ description: 'Top 5 Impresoras Combinadas' })
  @Get('unit/top-combined')
  async getUnitTopCombined(
    @CurrentUser('internal') user: UserJwtPayload,
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    return this.printersStatsService.getUnitCombinedTopConsumers(unitId);
  }

  @ApiOperation({
    summary:
      'Obtener top consumidores de impresión de un mes específico para la unidad',
  })
  @ApiQuery({ name: 'year', required: true, type: Number })
  @ApiQuery({ name: 'month', required: true, type: Number })
  @ApiOkResponse({ description: 'Top Impresoras por Volumen' })
  @Get('unit/top-consumers')
  async getUnitTopConsumers(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('year') year: string,
    @Query('month') month: string,
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    return this.printersStatsService.getUnitTopPrintConsumers(
      unitId,
      parseInt(year || new Date().getFullYear().toString()),
      parseInt(month || (new Date().getMonth() + 1).toString()),
    );
  }

  @ApiOperation({
    summary:
      'Obtener listado de impresoras que requieren atención inmediata (Alertas/Tóner bajo)',
  })
  @ApiOkResponse({
    description: 'Listado de impresoras críticas',
  })
  @Get('unit/attention-required')
  async getAttentionRequired(@CurrentUser('internal') user: UserJwtPayload) {
    const userUnitId = user.unitId || user.areaId;
    if (!userUnitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    return this.printersStatsService.getPrintersRequiringAttention(userUnitId);
  }

  @ApiOperation({
    summary: 'Obtener listado completo de impresoras de la unidad',
  })
  @ApiOkResponse({
    description: 'Listado de impresoras de la unidad',
    type: [PrinterSummaryDto],
  })
  @Get('unit')
  async getByUnit(@CurrentUser('internal') user: UserJwtPayload) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }
    return this.printersService.getPrintersByUnit(unitId);
  }

  @ApiOperation({
    summary: 'Obtener el correo del técnico activo de la unidad del usuario',
  })
  @ApiOkResponse({ description: 'Correo y nombre del técnico de unidad' })
  @Get('unit/technician')
  async getUnitTechnician(@CurrentUser('internal') user: UserJwtPayload) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    return this.printersService.getUnitTechnicianEmail(unitId);
  }

  @ApiOperation({
    summary: 'Consultar el progreso del último barrido SNMP',
  })
  @ApiOkResponse({ description: 'Estado del barrido en curso o del último ejecutado' })
  @Roles('super_admin', 'admin', 'collaborator')
  @Get('sync/status')
  getSyncStatus() {
    return this.snmpService.getSweepStatus();
  }

  // ==========================================
  //  DYNAMIC ID ENDPOINTS
  // ==========================================

  @ApiOperation({
    summary: 'Obtener historial de impresiones (Rango de Fechas)',
  })
  @ApiParam({ name: 'id', description: 'ID de la impresora' })
  @ApiQuery({ name: 'startYear', required: false, type: Number })
  @ApiQuery({ name: 'startMonth', required: false, type: Number })
  @ApiQuery({ name: 'endYear', required: false, type: Number })
  @ApiQuery({ name: 'endMonth', required: false, type: Number })
  @ApiOkResponse({
    description: 'Historial mensual',
    type: [PrinterHistoryDto],
  })
  @Get(':id/history')
  async getHistory(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
    @Query('startYear') startYear?: string,
    @Query('startMonth') startMonth?: string,
    @Query('endYear') endYear?: string,
    @Query('endMonth') endMonth?: string,
  ) {
    if (!user?.areaId)
      throw new ForbiddenException('El usuario no tiene un área asignada');

    return this.printersStatsService.getPrinterHistory(id, user.areaId, {
      startYear: startYear ? parseInt(startYear) : undefined,
      startMonth: startMonth ? parseInt(startMonth) : undefined,
      endYear: endYear ? parseInt(endYear) : undefined,
      endMonth: endMonth ? parseInt(endMonth) : undefined,
    });
  }

  @ApiOperation({
    summary: 'Obtener Estadísticas Mensuales (Impresiones vs Tóner)',
  })
  @ApiParam({ name: 'id', description: 'ID de la impresora' })
  @ApiOkResponse({ description: 'Datos agrupados para gráficas (Recharts)' })
  @Get(':id/monthly-stats')
  async getMonthlyStats(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
  ) {
    if (!user?.areaId)
      throw new ForbiddenException('El usuario no tiene un área asignada');
    return this.printersStatsService.getMonthlyStats(id, user.areaId);
  }

  @ApiOperation({ summary: 'Obtener resumen anual de impresora' })
  @ApiParam({ name: 'id', description: 'ID de la impresora' })
  @ApiParam({ name: 'year', description: 'Año a consultar' })
  @ApiOkResponse({
    description: 'Resumen anual',
    type: PrinterYearlySummaryDto,
  })
  /**
   * @method getYearlySummary
   * @description Genera un resumen ejecutivo del desempeño anual de una impresora.
   * @param {UserJwtPayload} user - Usuario autenticado para validación de unidad.
   * @param {string} id - ID del activo.
   * @param {number} year - Año a consultar.
   * @returns {Promise<PrinterYearlySummaryDto>}
   */
  @Get(':id/summary/:year')
  async getYearlySummary(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
    @Param('year', ParseIntPipe) year: number,
  ) {
    if (!user?.areaId)
      throw new ForbiddenException('El usuario no tiene un área asignada');

    return this.printersStatsService.getPrinterYearlySummary(id, user.areaId, year);
  }

  @ApiOperation({ summary: 'Comparar últimos N meses' })
  @ApiParam({ name: 'id', description: 'ID de la impresora' })
  @ApiQuery({
    name: 'months',
    required: false,
    type: Number,
    description: 'Cantidad de meses a comparar (default: 3)',
  })
  @ApiOkResponse({
    description: 'Comparación mensual',
    type: [PrinterComparisonDto],
  })
  @Get(':id/compare')
  async getComparison(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
    @Query('months') months?: string,
  ) {
    if (!user?.areaId)
      throw new ForbiddenException('El usuario no tiene un área asignada');

    const monthsLimit = months ? parseInt(months) : 3;
    return this.printersStatsService.getPrinterComparison(
      id,
      user.areaId,
      monthsLimit,
    );
  }

  @ApiOperation({
    summary: 'Obtener historial de nivel de tóner de los últimos 30 días',
  })
  @ApiParam({ name: 'id', description: 'ID de la impresora' })
  @ApiOkResponse({ description: 'Historial de tóner', type: [Object] })
  @Get(':id/toner-history')
  async getTonerHistory(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
  ) {
    if (!user?.areaId)
      throw new ForbiddenException('El usuario no tiene un área asignada');

    return this.printersStatsService.getTonerHistory(id, user.areaId);
  }

  // ==========================================
  //  ALERTS ENDPOINTS
  // ==========================================

  @ApiOperation({ summary: 'Obtener alertas activas de la impresora' })
  @ApiParam({ name: 'id', description: 'ID de la impresora' })
  @ApiOkResponse({ description: 'Listado de alertas pendientes' })
  @Get(':id/alerts')
  async getPrinterAlerts(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    return this.printersService.getActiveAlerts(id, unitId);
  }

  @ApiOperation({ summary: 'Resolver / Marcar como revisada una alerta' })
  @ApiParam({ name: 'alertId', description: 'ID de la alerta' })
  @ApiOkResponse({ description: 'Alerta resuelta' })
  @Roles('super_admin', 'admin')
  @Post('alerts/:alertId/resolve')
  async resolveAlert(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('alertId') alertId: string,
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    return this.printersService.resolveAlert(alertId, unitId);
  }

  // ==========================================

  //  BASIC ENDPOINTS
  // ==========================================

  @ApiOperation({
    summary: 'Obtener listado de impresoras del área del usuario',
  })
  @ApiOkResponse({
    description: 'Listado de impresoras del área',
    type: [PrinterSummaryDto],
  })
  @Get()
  async getAll(@CurrentUser('internal') user: UserJwtPayload) {
    const areaId = user.departmentId || user.areaId;
    if (!areaId) {
      throw new ForbiddenException('El usuario no tiene un área asignada');
    }
    return this.printersService.getPrintersByUserArea(areaId);
  }

  @ApiOperation({
    summary: 'Obtener detalles de una impresora por ID (Lectura Universal)',
  })
  @ApiParam({ name: 'id', description: 'ID de la impresora' })
  @ApiOkResponse({
    description: 'Detalle de la impresora',
    type: PrinterSummaryDto,
  })
  @Roles('super_admin', 'admin', 'collaborator', 'visitor') // Accesible por todos
  @Get(':id')
  async getOne(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }
    const printer = await this.printersService.getPrinterById(id, unitId);

    if (!printer) {
      throw new NotFoundException('Impresora no encontrada');
    }

    return printer;
  }

  @ApiOperation({ summary: 'Registrar cambio manual de tóner' })
  @ApiParam({ name: 'id', description: 'ID de la impresora' })
  @ApiOkResponse({ description: 'Confirmación de registro' })
  @Roles('super_admin', 'admin', 'collaborator')
  @Post(':id/toner-change')
  async registerManualTonerChange(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');

    return this.printersService.registerManualTonerChange(id, unitId);
  }

  @ApiOperation({ summary: 'Forzar barrido SNMP de todas las impresoras' })
  @ApiOkResponse({ description: 'Resultado del barrido' })
  /**
   * Dispara una sincronización SNMP forzada para todas las impresoras del sistema.
   * Restringido a roles administrativos.
   * 
   * @returns {Promise<any>}
   * @memberof PrintersController
   */
  @Roles('super_admin', 'admin')
  @Post('sync')
  async syncAll(@CurrentUser('internal') user: UserJwtPayload) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    return this.snmpService.forcePrinterUpdate(undefined, unitId);
  }

  @ApiOperation({ summary: 'Forzar cierre estadístico mensual (pruebas/adelanto)' })
  @ApiOkResponse({ description: 'Resultado del cierre' })
  @Roles('super_admin', 'admin')
  @Post('sync/monthly-closing')
  async forceMonthlyClosing(@CurrentUser('internal') user: UserJwtPayload) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    return this.snmpService.forceMonthlyClosing(undefined, unitId);
  }


  @ApiOperation({
    summary: 'Forzar actualización SNMP de una impresora específica',
  })
  @ApiParam({ name: 'id', description: 'ID de la impresora (assetId)' })
  @ApiOkResponse({ description: 'Resultado de la actualización' })
  @Roles('super_admin', 'admin', 'collaborator')
  @Post(':id/sync')
  async syncOne(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    return this.snmpService.forcePrinterUpdate(id, unitId);
  }

  @ApiOperation({ summary: 'Solicitar consumibles para la impresora' })
  @ApiParam({ name: 'id', description: 'ID de la impresora' })
  @ApiBody({
    schema: { type: 'object', properties: { email: { type: 'string' } } },
  })
  /**
   * Inicia el flujo de solicitud de consumibles para una impresora específica.
   * Genera reporte visual y envía correo institucional.
   * 
   * @param {UserJwtPayload} user - Usuario autenticado.
   * @param {string} id - ID de la impresora.
   * @param {string} email - Correo adicional opcional del solicitante.
   * @returns {Promise<void>}
   * @memberof PrintersController
   */
  @Roles('super_admin', 'admin', 'collaborator')
  @Post(':id/request-consumables')
  async requestConsumables(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
    @Body('email') email: string,
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');

    const printer = await this.printersService.getPrinterById(id, unitId);
    if (!printer) throw new NotFoundException('Impresora no encontrada');

    // Por defecto se envía al técnico de la unidad; el correo del body tiene prioridad.
    const technician = await this.printersService.getUnitTechnicianEmail(unitId);
    const recipient = (email || technician.email || user.email || '').trim().toLowerCase();
    if (!recipient) {
      throw new BadRequestException('No hay correo destinatario disponible para la unidad');
    }

    // Esperamos el envío real (SMTP) para que el frontend no confirme en falso.
    return this.reportsConsumablesService.sendConsumableRequest(
      id,
      printer.ipAddress,
      recipient,
    );
  }
}
