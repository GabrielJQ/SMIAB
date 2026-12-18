import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  Headers,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { SupabaseAuthGuard } from '../../auth/guards/supabase-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserJwtPayload } from '../../auth/interfaces/user-jwt.interface';
import { resolveRequestedUnitIds } from '../../common/utils/unit-scope';
import { AuditService } from './audit.service';
import type { AuditRuleCode, AuditSeverity } from './domain/audit-rules.engine';
import { ReviewAuditAlertDto } from './dto/review-audit-alert.dto';

@ApiTags('Audit (Biweekly Preventive Alerts)')
@Controller('audit')
@UseGuards(SupabaseAuthGuard, RolesGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @ApiOperation({ summary: 'Listar alertas de auditoría preventiva por Unidad Operativa' })
  @Get('alerts')
  async listAlerts(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('status') status?: 'OPEN' | 'REVIEWED' | 'DISMISSED',
    @Query('severity') severity?: AuditSeverity,
    @Query('ruleCode') ruleCode?: AuditRuleCode,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.auditService.listAlerts(unitIds, { status, severity, ruleCode });
  }

  @ApiOperation({ summary: 'Registrar revisión humana de una alerta (Constitución P5)' })
  @Roles('super_admin', 'admin', 'collaborator')
  @Post('alerts/:id/review')
  async reviewAlert(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
    @Body() dto: ReviewAuditAlertDto,
  ) {
    const unitIds = resolveRequestedUnitIds(user);
    return this.auditService.reviewAlert(id, unitIds, dto, user.email);
  }

  @ApiOperation({ summary: 'Ejecutar motor de reglas explicables AUD-01..07 para la(s) unidad(es) en alcance' })
  @Roles('super_admin', 'admin')
  @Post('run')
  async runEvaluation(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.auditService.evaluateUnits(unitIds);
  }

  @ApiOperation({ summary: 'Generar/despachar concentrado bisemanal por U.O. (AUDIT_MAIL_DRY_RUN=true por defecto)' })
  @Roles('super_admin', 'admin')
  @Post('dispatch-biweekly')
  async dispatchBiweekly(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.auditService.dispatchBiweeklyReport(unitIds);
  }
}
