jest.mock('p-limit', () => () => (fn: () => unknown) => fn());
jest.mock('puppeteer', () => ({
  launch: jest.fn().mockResolvedValue({
    newPage: jest.fn().mockResolvedValue({
      setContent: jest.fn().mockResolvedValue(undefined),
      pdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4-MOCK-APB2026')),
    }),
    close: jest.fn().mockResolvedValue(undefined),
  }),
}));

import { ForbiddenException } from '@nestjs/common';
import { buildApb2026DocumentHtml } from '../../../src/modules/official-docs/domain/apb-2026-template';
import {
  buildSitMonthlyConsolidation,
  dedupeEmails,
} from '../../../src/modules/official-docs/domain/sit-projection';
import { OfficialDocsService } from '../../../src/modules/official-docs/official-docs.service';

describe('P2-T3: OfficialDocsModule — APB 2026 2-page PDF, SIT projection, DRY_RUN & idempotency', () => {
  describe('APB 2026 HTML template', () => {
    it('renders 2 pages with dynamic unit location, PF-1100 tray, stats annex, and escapes HTML', () => {
      const html = buildApb2026DocumentHtml({
        unitName: 'Jalisco',
        departmentName: 'ALMACEN EL TUITO <OESTE>',
        dateLabel: '18 de diciembre de 2026',
        responsibleName: 'Jaime Navarro Rodríguez',
        responsibleEmail: 'jnavarro@alimentacionbienestar.gob.mx',
        responsibleExpediente: '6079',
        assetId: '813',
        marca: 'Kyocera',
        modelo: 'ECOSYS MA4000wifx',
        serie: '1LT5Y04063',
        ipAddress: '10.102.14.129',
        accessorySerial: 'VFD57H3591',
        accessoryPartida: 17,
        boxesDelivered: 1,
        sheetsDelivered: 5000,
        counterAtDelivery: 1200,
        currentCounter: 4800,
        wasteSheetsReported: 100,
        reconciliationStatus: 'REORDER_SOON',
        documentHash: 'abc123sha256',
      });

      expect(html).toContain('REGISTRO DE DISTRIBUCIÓN DE PAPEL');
      expect(html).toContain('ALIMENTACIÓN/UAF/GS/SIT/553/2026');
      expect(html).toContain('Jalisco');
      expect(html).toContain('VFD57H3591');
      expect(html).toContain('6079');
      expect(html).toContain('ESTADÍSTICA DEL EQUIPO');
      expect(html).toContain('page-break-before: always');
      expect(html).toContain('ALMACEN EL TUITO &lt;OESTE&gt;');
      expect(html).not.toContain('ALMACEN EL TUITO <OESTE>');
    });
  });

  describe('SIT monthly projection & email deduplication', () => {
    it('applies seasonal factor for December-January projections and keeps 1.0 for normal months', () => {
      const decProj = buildSitMonthlyConsolidation({
        year: 2026,
        month: 11, // Next month is December -> seasonal applies
        unitId: '4',
        unitName: 'Jalisco',
        activePrintersCount: 15,
        deliveries: [
          { boxesDelivered: 1, sheetsDelivered: 5000, sheetsConsumed: 4500, wasteSheetsReported: 100 },
          { boxesDelivered: 1, sheetsDelivered: 5000, sheetsConsumed: 4200, wasteSheetsReported: 50 },
        ],
      });

      expect(decProj.seasonalFactor).toBe(1.25);
      expect(decProj.recommendedBoxesNextMonth).toBe(3); // ceil(2 * 1.25) = 3

      const mayProj = buildSitMonthlyConsolidation({
        year: 2026,
        month: 4, // Next month is May -> normal 1.0
        unitId: '4',
        unitName: 'Jalisco',
        activePrintersCount: 15,
        deliveries: [
          { boxesDelivered: 2, sheetsDelivered: 10000, sheetsConsumed: 9000, wasteSheetsReported: 0 },
        ],
      });

      expect(mayProj.seasonalFactor).toBe(1);
      expect(mayProj.recommendedBoxesNextMonth).toBe(2);
    });

    it('deduplicates CC emails case-insensitively and excludes To addresses', () => {
      const cc = dedupeEmails(
        ['LGUTIERREZ@alimentacionbienestar.gob.mx', 'lgutierrez@alimentacionbienestar.gob.mx', 'mesadeservicio@alimentacionbienestar.gob.mx', null, 'invalid'],
        ['mesadeservicio@alimentacionbienestar.gob.mx'],
      );
      expect(cc).toEqual(['lgutierrez@alimentacionbienestar.gob.mx']);
    });
  });

  describe('OfficialDocsService dispatch safety (DRY_RUN + idempotency)', () => {
    const buildService = (env: Record<string, string | undefined> = {}) => {
      const deliveryRepo: any = {
        findOne: jest.fn(),
        find: jest.fn().mockResolvedValue([]),
      };
      const accessoryRepo: any = { findOne: jest.fn().mockResolvedValue({ serialNumber: 'VFD57H3412', partida: 1 }) };
      const dispatchLogRepo: any = {
        findOne: jest.fn().mockResolvedValue(null),
        find: jest.fn().mockResolvedValue([]),
        create: jest.fn((v) => ({ id: '501', ...v })),
        save: jest.fn(async (v) => v),
      };
      const printerQb: any = {
        innerJoinAndSelect: jest.fn().mockReturnThis(),
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({
          assetId: '812',
          unitId: '4',
          ipPrinter: '10.101.14.14',
          totalPagesPrinted: '4500',
          unit: { id: '4', uninom: 'Jalisco' },
          department: { id: '10', areanom: 'GERENCIA DE SUCURSAL' },
          asset: {
            id: '812',
            marca: 'Kyocera',
            modelo: 'ECOSYS MA4000wifx',
            serie: '1LT5Y04066',
            estado: 'OPERACION',
            assignments: [
              {
                isCurrent: true,
                employee: {
                  nombre: 'Víctor Manuel',
                  apellido_pat: 'Mejía',
                  apellido_mat: 'Rodríguez',
                  email: 'vmejia@alimentacionbienestar.gob.mx',
                  expediente: '1029',
                },
              },
            ],
          },
        }),
        getCount: jest.fn().mockResolvedValue(15),
      };
      const printerRepo: any = { createQueryBuilder: jest.fn(() => printerQb) };
      const unitTechQb: any = {
        innerJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          { employee: { email: 'LGUTIERREZ@ALIMENTACIONBIENESTAR.GOB.MX' } },
        ]),
      };
      const unitTechRepo: any = { createQueryBuilder: jest.fn(() => unitTechQb) };
      const supabaseService: any = {
        getAdminClient: () => ({
          from: () => ({
            select: () => ({
              eq: () => ({
                eq: jest.fn().mockResolvedValue({ data: [], error: null }),
              }),
            }),
          }),
        }),
      };
      const mailerService: any = {
        sendMail: jest.fn().mockResolvedValue({ messageId: '<msg-real-1@smiab>' }),
      };
      const configService: any = { get: jest.fn((k: string) => env[k]) };

      const service = new OfficialDocsService(
        deliveryRepo,
        accessoryRepo,
        dispatchLogRepo,
        printerRepo,
        unitTechRepo,
        supabaseService,
        mailerService,
        configService,
      );

      return { service, deliveryRepo, dispatchLogRepo, mailerService };
    };

    it('defaults to DRY_RUN=true (does NOT call mailerService.sendMail) and records SHA-256 + idempotency key', async () => {
      const { service, deliveryRepo, dispatchLogRepo, mailerService } = buildService({});
      deliveryRepo.findOne.mockResolvedValue({
        id: '99',
        assetId: '812',
        unitId: '4',
        boxesDelivered: 1,
        sheetsDelivered: 5000,
        counterAtDelivery: '1000',
        lastCounterObserved: '4500',
        wasteSheetsReported: 0,
        reconciliationStatus: 'OK',
        deliveredAt: new Date('2026-12-18T12:00:00Z'),
      });

      const res = await service.dispatchDeliveryPdf('99', ['4', '6']);

      expect(res.dryRun).toBe(true);
      expect(res.alreadyDispatched).toBe(false);
      expect(res.pdfSha256).toHaveLength(64);
      expect(mailerService.sendMail).not.toHaveBeenCalled();
      expect(dispatchLogRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          idempotencyKey: 'apb2026:delivery:99',
          dryRun: true,
          toList: ['mesadeservicio@alimentacionbienestar.gob.mx'],
          ccList: expect.arrayContaining([
            'lgutierrez@alimentacionbienestar.gob.mx',
            'vmejia@alimentacionbienestar.gob.mx',
          ]),
        }),
      );
    });

    it('enforces idempotency so a previously dispatched delivery is never sent twice', async () => {
      const { service, deliveryRepo, dispatchLogRepo, mailerService } = buildService({
        OFFICIAL_MAIL_DRY_RUN: 'false',
      });
      deliveryRepo.findOne.mockResolvedValue({ id: '99', assetId: '812', unitId: '4' });
      dispatchLogRepo.findOne.mockResolvedValue({
        id: '501',
        idempotencyKey: 'apb2026:delivery:99',
        status: 'SENT',
        dryRun: false,
        pdfSha256: 'existinghash',
      });

      const res = await service.dispatchDeliveryPdf('99', ['4']);

      expect(res.alreadyDispatched).toBe(true);
      expect(mailerService.sendMail).not.toHaveBeenCalled();
    });

    it('blocks cross-unit IDOR on dispatchDeliveryPdf BEFORE reading an already-SENT dispatch_log', async () => {
      const { service, deliveryRepo, dispatchLogRepo, mailerService } = buildService({
        OFFICIAL_MAIL_DRY_RUN: 'false',
      });
      // Delivery belongs to Oaxaca (unit 1) and already has a SENT log
      deliveryRepo.findOne.mockResolvedValue({ id: '99', assetId: '101', unitId: '1' });
      dispatchLogRepo.findOne.mockResolvedValue({
        id: '501',
        idempotencyKey: 'apb2026:delivery:99',
        status: 'SENT',
        dryRun: false,
        toList: ['mesadeservicio@alimentacionbienestar.gob.mx'],
      });

      // Jalisco+Colima user tries to call dispatch on Oaxaca delivery -> MUST throw 403 and NEVER read dispatchLogRepo
      await expect(service.dispatchDeliveryPdf('99', ['4', '6'])).rejects.toThrow(
        ForbiddenException,
      );
      expect(dispatchLogRepo.findOne).not.toHaveBeenCalled();
      expect(mailerService.sendMail).not.toHaveBeenCalled();
    });

    it('escapes HTML in official email body when OFFICIAL_MAIL_DRY_RUN=false', async () => {
      const { service, deliveryRepo, mailerService } = buildService({
        OFFICIAL_MAIL_DRY_RUN: 'false',
      });
      deliveryRepo.findOne.mockResolvedValue({
        id: '100',
        assetId: '812',
        unitId: '4',
        boxesDelivered: 1,
        sheetsDelivered: 5000,
        counterAtDelivery: '1000',
        lastCounterObserved: '4500',
        wasteSheetsReported: 0,
        reconciliationStatus: 'OK',
        deliveredAt: new Date('2026-12-18T12:00:00Z'),
      });
      // Inject HTML chars in unit/department/serie
      (service as any).printerRepo.createQueryBuilder().getOne.mockResolvedValueOnce({
        assetId: '812',
        unitId: '4',
        ipPrinter: '10.101.14.14',
        totalPagesPrinted: '4500',
        unit: { id: '4', uninom: 'Jalisco <script>' },
        department: { id: '10', areanom: 'GERENCIA & FINANZAS' },
        asset: {
          id: '812',
          marca: 'Kyocera',
          modelo: 'ECOSYS MA4000wifx',
          serie: 'SERIE<1>',
          estado: 'OPERACION',
          assignments: [],
        },
      });

      await service.dispatchDeliveryPdf('100', ['4']);

      expect(mailerService.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          html: expect.stringContaining('Jalisco &lt;script&gt;'),
        }),
      );
      const sentHtml = mailerService.sendMail.mock.calls[0][0].html as string;
      expect(sentHtml).not.toContain('<script>');
      expect(sentHtml).toContain('SERIE&lt;1&gt;');
    });
  });
});
