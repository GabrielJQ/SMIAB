import { Controller, Get, Headers, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ReportsExcelService } from './services/reports-excel.service';
import { ExportReportDto } from './dto/export-report.dto';
import { SupabaseAuthGuard } from '../../auth/guards/supabase-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserJwtPayload } from '../../auth/interfaces/user-jwt.interface';
import { resolveRequestedUnitIds } from '../../common/utils/unit-scope';

/**
 * @description Controlador encargado de la capa de presentación de reportes en formato hoja de cálculo.
 * Expone endpoints asegurados bajo Supabase (JWT) y el rol del colaborador/administrador.
 */
@Controller('reports')
@UseGuards(SupabaseAuthGuard, RolesGuard)
export class ReportsController {
  constructor(private readonly reportsExcelService: ReportsExcelService) {}

  @Get('export/excel')
  async exportExcel(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query() dto: ExportReportDto,
    @Res() res: Response,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, dto.unitId || headerUnitId);

    try {
      await this.reportsExcelService.exportExcel(unitIds, dto, res);
    } catch (error) {
      console.error('[ExportExcel Error]:', error);
      const message =
        error instanceof Error ? error.message : 'Error al generar el reporte';
      res.status(500).json({ statusCode: 500, message });
    }
  }
}
