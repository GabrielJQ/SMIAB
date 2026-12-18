import {
  Injectable,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SupabaseService } from '../../integrations/supabase/supabase.service';

import { TonersRepository } from './repositories/toners.repository';

import { TonerHistoryDto } from './dto/toner-history.dto';
import { TonerChangeResponseDto } from './dto/toner-change-response.dto';

import { PrinterTonerChange } from './entities/printer-toner-change.entity';
import { PrintersAccessService } from '../printers/printers-access.service';
import type { UnitScope } from '../../common/utils/unit-scope';

/**
 * @class TonersService
 * @description Servicio especializado en la trazabilidad del ciclo de vida de los tóners.
 * Gestiona el historial de cambios, identifica consumos atípicos y genera reportes de agotamiento.
 */
@Injectable()
export class TonersService {
  constructor(
    private readonly supabaseService: SupabaseService,
    @InjectRepository(PrinterTonerChange)
    private readonly printerTonerChangeRepository: Repository<PrinterTonerChange>,
    private readonly printersAccessService: PrintersAccessService,
    private readonly tonersRepository: TonersRepository,
  ) {}



  /**
   * @method getUnitHistory
   * @description Obtiene el conteo agregado de cambios de tóner por mes para una unidad administrativa.
   * Proporciona la base para el gráfico de "Agotamiento Mensual".
   * 
   * @param {string} unitId - ID de la unidad.
   * @param {Object} filters - Rango de fechas opcional.
   * @returns {Promise<TonerHistoryDto[]>} Lista de históricos por periodo.
   */
  async getUnitHistory(
    unitScope: UnitScope,
    filters: {
      startYear?: number;
      startMonth?: number;
      endYear?: number;
      endMonth?: number;
    },
  ) {
    const rows = await this.tonersRepository.getUnitTonerHistoryQuery(
      unitScope,
      filters.startYear || new Date().getFullYear(),
      filters.startMonth || new Date().getMonth() + 1,
    );
    return rows.map((row) => new TonerHistoryDto(row));
  }

  async getPrinterHistory(
    printerId: string,
    unitScope: UnitScope,
    filters: {
      startYear?: number;
      startMonth?: number;
      endYear?: number;
      endMonth?: number;
    },
  ) {
    await this.printersAccessService.validatePrinterAccess(printerId, unitScope);

    const rows = await this.tonersRepository.getPrinterTonerHistoryQuery(
      printerId,
      filters.startYear || new Date().getFullYear(),
      filters.startMonth || new Date().getMonth() + 1,
    );
    return rows.map((row) => new TonerHistoryDto(row));
  }

  async getUnitTopConsumers(
    unitScope: UnitScope,
    filters: {
      startYear?: number;
      startMonth?: number;
      endYear?: number;
      endMonth?: number;
    },
  ) {
    const rows = await this.tonersRepository.getUnitTopConsumersQuery(
      unitScope,
      filters.startYear,
      filters.startMonth,
    );
    return rows;
  }

  async getRecentChangesByUnit(unitScope: UnitScope) {
    const rows = await this.tonersRepository.getTonerHistoryByUnitQuery(unitScope);
    return rows.map((row) => new TonerChangeResponseDto(row));
  }

  async getRecentChangesByPrinter(
    printerId: string,
    unitScope: UnitScope,
    filters: {
      startYear?: number;
      startMonth?: number;
      endYear?: number;
      endMonth?: number;
    },
  ) {
    await this.printersAccessService.validatePrinterAccess(printerId, unitScope);

    const rows = await this.tonersRepository.getTonerHistoryByPrinterQuery(
      printerId,
      filters,
    );
    return rows.map((row) => new TonerChangeResponseDto(row));
  }

  async getMonthlySummaryByUnit(unitScope: UnitScope, months: number = 12) {
    const rows = await this.tonersRepository.getTonerHistoryMonthlyQuery(
      unitScope,
      months,
    );
    return rows;
  }
}
