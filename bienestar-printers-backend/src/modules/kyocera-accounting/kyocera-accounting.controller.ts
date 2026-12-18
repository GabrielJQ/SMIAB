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
import { KyoceraAccountingService } from './kyocera-accounting.service';
import {
  IngestJobLogsDto,
  IngestUserCountersDto,
} from './dto/kyocera-accounting.dto';

@ApiTags('Kyocera Job Accounting')
@Controller('kyocera-accounting')
@UseGuards(SupabaseAuthGuard, RolesGuard)
export class KyoceraAccountingController {
  constructor(private readonly accountingService: KyoceraAccountingService) {}

  @ApiOperation({ summary: 'Plan segmentado de cuentas (<100) y bajas por expediente para un equipo' })
  @Get('devices/:assetId/plan')
  async getDevicePlan(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('assetId') assetId: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user);
    return this.accountingService.getDeviceProvisioningPlan(assetId, unitIds);
  }

  @ApiOperation({ summary: 'Sincronizar cuentas/sondeo CCRX con mutex por IP (CCRX_DRY_RUN=true por defecto)' })
  @Roles('super_admin', 'admin')
  @Post('devices/:assetId/sync')
  async syncDevice(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('assetId') assetId: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user);
    return this.accountingService.syncDeviceAccounting(assetId, unitIds);
  }

  @ApiOperation({ summary: 'Ingestar metadatos de Job Log (idempotente, solo metadatos <= 120 chars)' })
  @Roles('super_admin', 'admin')
  @Post('devices/:assetId/jobs')
  async ingestJobs(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('assetId') assetId: string,
    @Body() dto: IngestJobLogsDto,
  ) {
    const unitIds = resolveRequestedUnitIds(user);
    return this.accountingService.ingestJobLogs(assetId, unitIds, dto.jobs);
  }

  @ApiOperation({ summary: 'Ingestar contadores acumulados por expediente' })
  @Roles('super_admin', 'admin')
  @Post('devices/:assetId/counters')
  async ingestCounters(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('assetId') assetId: string,
    @Body() dto: IngestUserCountersDto,
  ) {
    const unitIds = resolveRequestedUnitIds(user);
    return this.accountingService.ingestUserCounters(assetId, unitIds, dto.counters);
  }

  @ApiOperation({ summary: 'Consultar contadores de impresión/copia por expediente' })
  @Get('counters')
  async listCounters(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.accountingService.listUserCounters(unitIds);
  }

  @ApiOperation({ summary: 'Consultar metadatos recientes de trabajos (Job Log)' })
  @Get('jobs')
  async listJobs(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('limit') limit?: string,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.accountingService.listJobLogs(unitIds, limit ? parseInt(limit, 10) : 100);
  }
}
