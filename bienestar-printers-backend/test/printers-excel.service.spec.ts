import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as ExcelJS from 'exceljs';
import { PrintersExcelService } from '../src/modules/printers/printers-excel.service';
import { Printer } from '../src/modules/printers/entities/printer.entity';
import { PrinterMonthlyStat } from '../src/modules/printers/entities/printer-monthly-stat.entity';

async function createMockExcelBuffer(data: any[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');
  data.forEach((row, rIdx) => {
    row.forEach((cell, cIdx) => {
      sheet.getRow(rIdx + 1).getCell(cIdx + 1).value = cell;
    });
  });
  const buf = await workbook.xlsx.writeBuffer();
  return Buffer.from(buf);
}

describe('PrintersExcelService', () => {
  let service: PrintersExcelService;
  let printerRepo: any;
  let statRepo: any;

  beforeEach(async () => {
    const mockQueryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };

    const printerQb = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };

    printerRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      createQueryBuilder: jest.fn(() => printerQb),
      __qb: printerQb,
    };

    statRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((v) => ({ ...v })),
      save: jest.fn().mockImplementation(async (v) => v),
      createQueryBuilder: jest.fn(() => mockQueryBuilder),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PrintersExcelService,
        { provide: getRepositoryToken(Printer), useValue: printerRepo },
        { provide: getRepositoryToken(PrinterMonthlyStat), useValue: statRepo },
      ],
    }).compile();

    service = module.get(PrintersExcelService);
  });

  it('debería estar definido', () => {
    expect(service).toBeDefined();
  });

  it('debería arrojar error si falta la columna "ip"', async () => {
    const buffer = await createMockExcelBuffer([['otra_columna'], ['valor']]);
    await expect(service.processExcelHistory(buffer, 2025, 3)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('debería procesar filas en formato ancho con lookup por lote', async () => {
    printerRepo.__qb.getMany.mockResolvedValue([
      { assetId: 'printer-123', ipPrinter: '192.168.1.10' },
    ]);

    const data = [
      ['ip', 'ene-25', '', '', ''],
      ['', 'impresiones', 'copia', 'total', 'mensual'],
      ['192.168.1.10', 500, 100, 600, 600],
      ['192.168.1.99', 100, 10, 110, 110],
    ];
    const buffer = await createMockExcelBuffer(data);
    const result = await service.processExcelHistory(buffer, 2025, 3);

    expect(printerRepo.createQueryBuilder).toHaveBeenCalledWith('printer');
    expect(result.processed).toBe(1);
    expect(result.errors.length).toBe(1);
    expect(statRepo.save).toHaveBeenCalled();
  });

  it('debería procesar filas en formato largo', async () => {
    printerRepo.__qb.getMany.mockResolvedValue([
      { assetId: 'printer-xyz', ipPrinter: '10.0.0.5' },
    ]);

    const data = [
      ['ip', 'Mes', 'Año', 'total', 'mensual'],
      ['10.0.0.5', 'febrero', 2025, 300, 150],
      ['10.0.0.5', 'sin_mes', '', 10, 10],
    ];
    const buffer = await createMockExcelBuffer(data);
    const result = await service.processExcelHistory(buffer, 2025, 2);

    expect(result.processed).toBe(1);
  });
});
