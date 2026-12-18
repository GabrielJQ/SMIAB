import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Headers,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import type { Response } from 'express';
import { SupabaseAuthGuard } from '../../auth/guards/supabase-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserJwtPayload } from '../../auth/interfaces/user-jwt.interface';
import { resolveRequestedUnitIds } from '../../common/utils/unit-scope';
import { OfficialDocsService } from './official-docs.service';

@ApiTags('Official Docs (APB 2026 & SIT)')
@Controller('official-docs')
@UseGuards(SupabaseAuthGuard, RolesGuard)
export class OfficialDocsController {
  constructor(private readonly officialDocsService: OfficialDocsService) {}

  @ApiOperation({ summary: 'Vista previa HTML del formato oficial APB 2026 (2 páginas)' })
  @Get('deliveries/:id/preview')
  async previewDelivery(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const unitIds = resolveRequestedUnitIds(user);
    const html = await this.officialDocsService.renderDeliveryHtml(id, unitIds);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @ApiOperation({ summary: 'Descargar PDF oficial APB 2026 con anexo estadístico y SHA-256' })
  @Get('deliveries/:id/pdf')
  async downloadDeliveryPdf(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const unitIds = resolveRequestedUnitIds(user);
    const rendered = await this.officialDocsService.generateDeliveryPdf(id, unitIds);
    res.setHeader('Content-Type', rendered.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${rendered.fileName}"`);
    res.setHeader('X-Document-Sha256', rendered.pdfSha256);
    res.send(rendered.buffer);
  }

  @ApiOperation({ summary: 'Despachar PDF oficial APB 2026 a Mesa de Servicio (DRY_RUN por defecto, idempotente)' })
  @Roles('super_admin', 'admin', 'collaborator')
  @Post('deliveries/:id/dispatch')
  async dispatchDelivery(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user);
    return this.officialDocsService.dispatchDeliveryPdf(id, unitIds);
  }

  @ApiOperation({ summary: 'Consolidado mensual y proyección de cajas para SIT (Oficio 553/2026)' })
  @Get('sit-monthly')
  async getSitMonthly(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('year') year?: string,
    @Query('month') month?: string,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    const now = new Date();
    return this.officialDocsService.getSitMonthlyConsolidation(
      unitIds,
      year ? parseInt(year, 10) : now.getFullYear(),
      month ? parseInt(month, 10) : now.getMonth() + 1,
    );
  }

  @ApiOperation({ summary: 'Despachar consolidado mensual a SIT (DRY_RUN por defecto, idempotente)' })
  @Roles('super_admin', 'admin')
  @Post('sit-monthly/dispatch')
  async dispatchSitMonthly(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('year') year?: string,
    @Query('month') month?: string,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    const now = new Date();
    return this.officialDocsService.dispatchSitMonthlyReport(
      unitIds,
      year ? parseInt(year, 10) : now.getFullYear(),
      month ? parseInt(month, 10) : now.getMonth() + 1,
    );
  }

  @ApiOperation({ summary: 'Bitácora de despachos oficiales y SHA-256' })
  @Get('dispatch-log')
  async listDispatchLogs(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.officialDocsService.listDispatchLogs(unitIds);
  }
}
