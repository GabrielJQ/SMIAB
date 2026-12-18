import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { reconcileBoxDelivery } from '../../../src/modules/paper-control/domain/reconciliation.engine';
import { PaperControlService } from '../../../src/modules/paper-control/paper-control.service';

describe('P2-T2: PaperControlModule — Box Reconciliation Engine & Service', () => {
  describe('reconcileBoxDelivery (pure domain engine)', () => {
    it('returns OK when remaining sheets > 20% (> 1,000 of 5,000)', () => {
      const res = reconcileBoxDelivery({
        sheetsDelivered: 5000,
        counterAtDelivery: 10000,
        currentCounter: 12400,
        wasteSheetsReported: 100,
      });

      expect(res.sheetsConsumed).toBe(2400);
      expect(res.sheetsAccounted).toBe(2500);
      expect(res.estimatedRemaining).toBe(2500);
      expect(res.status).toBe('OK');
    });

    it('returns REORDER_SOON when remaining sheets <= 20% and >= 0', () => {
      const res = reconcileBoxDelivery({
        sheetsDelivered: 5000,
        counterAtDelivery: 10000,
        currentCounter: 14200,
        wasteSheetsReported: 50,
      });

      expect(res.estimatedRemaining).toBe(750);
      expect(res.status).toBe('REORDER_SOON');
    });

    it('returns EARLY_REQUEST_MISMATCH when replacement requested with < 75% accounted', () => {
      const res = reconcileBoxDelivery({
        sheetsDelivered: 5000,
        counterAtDelivery: 10000,
        currentCounter: 12000,
        wasteSheetsReported: 200,
        isEarlyReplacementRequest: true,
      });

      expect(res.sheetsAccounted).toBe(2200);
      expect(res.unjustifiedGap).toBe(2800);
      expect(res.status).toBe('EARLY_REQUEST_MISMATCH');
    });

    it('returns UNTRACKED_SURPLUS when accounted sheets exceed delivered + 10% (> 5,500)', () => {
      const res = reconcileBoxDelivery({
        sheetsDelivered: 5000,
        counterAtDelivery: 10000,
        currentCounter: 15800,
        wasteSheetsReported: 0,
      });

      expect(res.sheetsConsumed).toBe(5800);
      expect(res.estimatedRemaining).toBe(-800);
      expect(res.status).toBe('UNTRACKED_SURPLUS');
    });

    it('handles hardware swap / counter reset without truncating consumption to 0', () => {
      const res = reconcileBoxDelivery({
        sheetsDelivered: 5000,
        counterAtDelivery: 250000,
        currentCounter: 4300,
        wasteSheetsReported: 100,
        deviceSerialAtDelivery: 'OLD-LEXMARK',
        currentDeviceSerial: '1LT5Y04066',
      });

      expect(res.sheetsConsumed).toBe(4300);
      expect(res.sheetsAccounted).toBe(4400);
      expect(res.status).toBe('REORDER_SOON');
    });
  });

  describe('PaperControlService', () => {
    const buildService = () => {
      const accessoryRepo: any = { find: jest.fn().mockResolvedValue([]) };
      const batchRepo: any = {
        find: jest.fn().mockResolvedValue([]),
        findOne: jest.fn(),
        create: jest.fn((v) => ({ id: '10', ...v })),
        save: jest.fn(async (v) => v),
      };
      const deliveryRepo: any = {
        find: jest.fn().mockResolvedValue([]),
        findOne: jest.fn(),
        create: jest.fn((v) => ({ id: '99', ...v })),
        save: jest.fn(async (v) => v),
      };
      const printerQb: any = {
        innerJoinAndSelect: jest.fn().mockReturnThis(),
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn(),
        getMany: jest.fn().mockResolvedValue([]),
      };
      const printerRepo: any = {
        createQueryBuilder: jest.fn(() => printerQb),
      };
      const accessService: any = {
        validatePrinterAccess: jest.fn(),
      };
      const eventEmitter: any = { emit: jest.fn() };

      const service = new PaperControlService(
        accessoryRepo,
        batchRepo,
        deliveryRepo,
        printerRepo,
        accessService,
        eventEmitter,
      );

      return { service, accessoryRepo, batchRepo, deliveryRepo, printerQb, accessService, eventEmitter };
    };

    it('closes previous open box as EARLY_REQUEST_MISMATCH, decrements batch, and opens new box', async () => {
      const { service, batchRepo, deliveryRepo, printerQb, accessService, eventEmitter } = buildService();

      accessService.validatePrinterAccess.mockResolvedValue({ assetId: '812', unitId: '4' });
      printerQb.getOne.mockResolvedValue({
        assetId: '812',
        unitId: '4',
        totalPagesPrinted: '11500',
        asset: {
          id: '812',
          estado: 'OPERACION',
          serie: '1LT5Y04066',
          assignments: [{ employeeId: '1029', isCurrent: true }],
        },
      });
      deliveryRepo.findOne.mockResolvedValue({
        id: '50',
        assetId: '812',
        unitId: '4',
        sheetsDelivered: 5000,
        counterAtDelivery: '10000',
        wasteSheetsReported: 0,
        status: 'OPEN',
        reconciliationStatus: 'OK',
      });
      batchRepo.findOne.mockResolvedValue({
        id: '10',
        unitId: '4',
        boxesRemaining: 5,
        sheetsPerBox: 5000,
      });

      const result = await service.createDelivery(
        ['4', '6'],
        { assetId: '812', batchId: '10', boxesDelivered: 1, wasteOnPreviousBox: 100 },
        'lgutierrez@alimentacionbienestar.gob.mx',
      );

      expect(result.previousClosed?.reconciliationStatus).toBe('EARLY_REQUEST_MISMATCH');
      expect(result.previousClosed?.status).toBe('CLOSED');
      expect(batchRepo.save).toHaveBeenCalledWith(expect.objectContaining({ boxesRemaining: 4 }));
      expect(result.delivery.sheetsDelivered).toBe(5000);
      expect(result.delivery.counterAtDelivery).toBe('11500');
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'paper.reconciliation.mismatch',
        expect.objectContaining({ assetId: '812', unitId: '4', status: 'EARLY_REQUEST_MISMATCH' }),
      );
    });

    it('rejects creating delivery for a BAJA asset', async () => {
      const { service, printerQb, accessService } = buildService();
      accessService.validatePrinterAccess.mockResolvedValue({ assetId: '810', unitId: '4' });
      printerQb.getOne.mockResolvedValue({
        assetId: '810',
        unitId: '4',
        totalPagesPrinted: '100',
        asset: { id: '810', estado: 'BAJA' },
      });

      await expect(
        service.createDelivery(['4'], { assetId: '810', boxesDelivered: 1 }, 'admin@test.com'),
      ).rejects.toThrow(BadRequestException);
    });

    it('blocks updating waste on a delivery belonging to another unit', async () => {
      const { service, deliveryRepo } = buildService();
      deliveryRepo.findOne.mockResolvedValue({ id: '77', assetId: '101', unitId: '1' });

      await expect(service.updateDeliveryWaste('77', ['4', '6'], 150)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });
});
