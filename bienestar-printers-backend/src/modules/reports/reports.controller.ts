import { Controller, Get, Query, Res, UseGuards, ForbiddenException } from '@nestjs/common';
import type { Response } from 'express';
import { ReportsExcelService } from './services/reports-excel.service';
import { ExportReportDto } from './dto/export-report.dto';
import { SupabaseAuthGuard } from '../../auth/guards/supabase-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserJwtPayload } from '../../auth/interfaces/user-jwt.interface';

/**
 * @description Controlador encargado de la capa de presentación de reportes en formato hoja de cálculo.
 * Expone endpoints asegurados bajo Supabase (JWT) y el rol del colaborador/administrador.
 */
@Controller('reports')
@UseGuards(SupabaseAuthGuard, RolesGuard)
export class ReportsController {
  constructor(private readonly reportsExcelService: ReportsExcelService) {}

  /**
   * @description Endpoint tipo GET que construye y transfiere el reporte de impresoras (mensual/anual) en formato Excel (.xlsx).
   * Valida la identidad y pertenencia institucional del usuario conectado.
   * 
   * @param {UserJwtPayload} user - Payload encriptado extraído del token, contiene el `unitId` o `areaId`.
   * @param {ExportReportDto} dto - Parámetros de validación de URL (tipo de reporte, año y mes).
   * @param {Response} res - Objeto respuesta nativo de Express (vital para forzar la descarga de binarios).
   * @returns {Promise<void>} Streaming del archivo Excel directamente a la red del cliente.
   */
  @Get('export/excel')
  async exportExcel(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query() dto: ExportReportDto,
    @Res() res: Response
  ) {
    const unitId = user.unitId || user.areaId;
    if (!unitId) throw new ForbiddenException('El usuario no tiene una unidad asignada');
    
    try {
      await this.reportsExcelService.exportExcel(unitId, dto, res);
    } catch (error) {
      console.error('[ExportExcel Error]:', error);
      const message =
        error instanceof Error ? error.message : 'Error al generar el reporte';
      res.status(500).json({ statusCode: 500, message });
    }
  }
}
