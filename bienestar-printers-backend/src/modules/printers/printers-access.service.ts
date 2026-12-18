import { Injectable, ForbiddenException, BadRequestException } from '@nestjs/common';
import { PrintersRepository } from './repositories/printers.repository';
import {
  normalizeUnitIds,
  resolveRequestedUnitIds,
  type UnitScope,
} from '../../common/utils/unit-scope';

@Injectable()
export class PrintersAccessService {
  constructor(
    private readonly printersRepository: PrintersRepository,
  ) {}

  resolveRequestedUnitIds(
    user?: { unitIds?: string[]; unitId?: string; areaId?: string } | null,
    requestedUnitId?: string | null,
  ): string[] {
    return resolveRequestedUnitIds(user, requestedUnitId);
  }

  /**
   * @method validatePrinterAccess
   * @description Verifica si una impresora existe y si el usuario tiene permiso para acceder a ella
   * basándose en la(s) Unidad(es) Operativa(s) autorizada(s).
   */
  async validatePrinterAccess(printerId: string, userUnitScope: UnitScope) {
    const allowedUnits = normalizeUnitIds(userUnitScope);
    if (allowedUnits.length === 0) {
      throw new ForbiddenException('El usuario no tiene una unidad asignada');
    }

    const row = await this.printersRepository.getPrinterByIdQuery(printerId);
    if (!row) {
      throw new BadRequestException('Impresora no encontrada');
    }

    const printerUnitId = row.unitId?.toString();

    if (!printerUnitId || !allowedUnits.includes(printerUnitId)) {
      throw new ForbiddenException('No tienes acceso a esta impresora (otra unidad)');
    }

    return row;
  }
}
