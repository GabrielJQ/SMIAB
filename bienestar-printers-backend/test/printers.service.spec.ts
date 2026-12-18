import { Test, TestingModule } from '@nestjs/testing';
import { PrintersService } from '../src/modules/printers/printers.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Printer } from '../src/modules/printers/entities/printer.entity';
import { PrinterMonthlyStat } from '../src/modules/printers/entities/printer-monthly-stat.entity';
import { PrinterStatusLog } from '../src/modules/printers/entities/printer-status-log.entity';
import { PrinterTonerChange } from '../src/modules/toners/entities/printer-toner-change.entity';
import { Alert } from '../src/modules/printers/entities/alert.entity';
import { UnitTechnician } from '../src/modules/printers/entities/unit-technician.entity';
import { SupabaseService } from '../src/integrations/supabase/supabase.service';
import { PrintersAccessService } from '../src/modules/printers/printers-access.service';
import { PrintersRepository } from '../src/modules/printers/repositories/printers.repository';

describe('PrintersService', () => {
  let service: PrintersService;
  let mockRepository: any;

  beforeEach(async () => {
    const mockQueryBuilder = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValueOnce(5).mockResolvedValueOnce(2),
    };

    mockRepository = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockReturnValue({}),
      save: jest.fn().mockResolvedValue({}),
      count: jest.fn().mockResolvedValue(5),
      createQueryBuilder: jest.fn(() => mockQueryBuilder),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PrintersService,
        { provide: getRepositoryToken(Printer), useValue: mockRepository },
        { provide: getRepositoryToken(PrinterMonthlyStat), useValue: mockRepository },
        { provide: getRepositoryToken(PrinterStatusLog), useValue: mockRepository },
        { provide: getRepositoryToken(PrinterTonerChange), useValue: mockRepository },
        { provide: getRepositoryToken(Alert), useValue: mockRepository },
        { provide: getRepositoryToken(UnitTechnician), useValue: mockRepository },
        { provide: SupabaseService, useValue: {} },
        { provide: PrintersAccessService, useValue: {} },
        { provide: PrintersRepository, useValue: {} },
      ],
    }).compile();

    service = module.get<PrintersService>(PrintersService);
  });

  it('debería estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('getOperationalStatus', () => {
    it('debería calcular correctamente totales, online y offline de las impresoras', async () => {
      const result = await service.getOperationalStatus('unit-123');

      expect(result).toBeDefined();
      expect(result.total).toBe(5);
      expect(result.online).toBe(2);
      expect(result.offline).toBe(3);
    });

    it('debería lanzar error si no se proporciona userUnitId', async () => {
      await expect(service.getOperationalStatus('')).rejects.toThrow(
        'El usuario no tiene una unidad asignada',
      );
    });
  });
});
