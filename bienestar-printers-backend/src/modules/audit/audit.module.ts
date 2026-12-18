import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PrintControlAuditAlert } from './entities/print-control-audit-alert.entity';
import { PrintControlPaperDelivery } from '../paper-control/entities/print-control-paper-delivery.entity';
import { PrintControlDispatchLog } from '../paper-control/entities/print-control-dispatch-log.entity';
import { PrintControlJobLog } from '../kyocera-accounting/entities/print-control-job-log.entity';
import { PrintControlUserCounter } from '../kyocera-accounting/entities/print-control-user-counter.entity';
import { Printer } from '../printers/entities/printer.entity';
import { UnitTechnician } from '../printers/entities/unit-technician.entity';
import { SupabaseModule } from '../../integrations/supabase/supabase.module';
import { AuditService } from './audit.service';
import { AuditController } from './audit.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PrintControlAuditAlert,
      PrintControlPaperDelivery,
      PrintControlDispatchLog,
      PrintControlJobLog,
      PrintControlUserCounter,
      Printer,
      UnitTechnician,
    ]),
    SupabaseModule,
  ],
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
