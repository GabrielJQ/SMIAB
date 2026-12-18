import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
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
import { PaperControlService } from './paper-control.service';
import {
  CreatePaperBatchDto,
  CreatePaperDeliveryDto,
  UpdateDeliveryWasteDto,
} from './dto/paper-control.dto';

@ApiTags('Paper Control')
@Controller('paper-control')
@UseGuards(SupabaseAuthGuard, RolesGuard)
export class PaperControlController {
  constructor(private readonly paperControlService: PaperControlService) {}

  @ApiOperation({ summary: 'Resumen de control de papel, bandejas PF-1100 y semáforo de conciliación' })
  @Get('overview')
  async getOverview(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.paperControlService.getOverview(unitIds);
  }

  @ApiOperation({ summary: 'Listar remesas de papel recibidas por Unidad Operativa' })
  @Get('batches')
  async listBatches(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.paperControlService.listBatches(unitIds);
  }

  @ApiOperation({ summary: 'Registrar nueva remesa de papel (Industrias Sandoval)' })
  @Roles('super_admin', 'admin', 'collaborator')
  @Post('batches')
  async createBatch(
    @CurrentUser('internal') user: UserJwtPayload,
    @Body() dto: CreatePaperBatchDto,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(
      user,
      dto.unitId || queryUnitId || headerUnitId,
    );
    return this.paperControlService.createBatch(unitIds, dto, user.email);
  }

  @ApiOperation({ summary: 'Listar entregas de cajas de papel' })
  @Get('deliveries')
  async listDeliveries(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('status') status?: 'OPEN' | 'CLOSED',
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.paperControlService.listDeliveries(unitIds, status);
  }

  @ApiOperation({ summary: 'Registrar entrega de caja de papel (1 caja = 5,000 hojas) a un equipo' })
  @Roles('super_admin', 'admin', 'collaborator')
  @Post('deliveries')
  async createDelivery(
    @CurrentUser('internal') user: UserJwtPayload,
    @Body() dto: CreatePaperDeliveryDto,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.paperControlService.createDelivery(unitIds, dto, user.email);
  }

  @ApiOperation({ summary: 'Declarar merma de hojas y recalcular conciliación de caja' })
  @Roles('super_admin', 'admin', 'collaborator')
  @Patch('deliveries/:id/waste')
  async updateWaste(
    @CurrentUser('internal') user: UserJwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateDeliveryWasteDto,
  ) {
    const unitIds = resolveRequestedUnitIds(user);
    return this.paperControlService.updateDeliveryWaste(
      id,
      unitIds,
      dto.wasteSheetsReported,
    );
  }

  @ApiOperation({ summary: 'Recalcular conciliación de todas las cajas abiertas en alcance' })
  @Roles('super_admin', 'admin')
  @Post('reconcile')
  async reconcileAll(
    @CurrentUser('internal') user: UserJwtPayload,
    @Query('unitId') queryUnitId?: string,
    @Headers('x-unit-id') headerUnitId?: string,
  ) {
    const unitIds = resolveRequestedUnitIds(user, queryUnitId || headerUnitId);
    return this.paperControlService.reconcileUnitOpenDeliveries(unitIds);
  }
}
