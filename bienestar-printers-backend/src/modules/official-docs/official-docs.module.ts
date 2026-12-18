import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PrintControlPaperDelivery } from '../paper-control/entities/print-control-paper-delivery.entity';
import { PrintControlAccessory } from '../paper-control/entities/print-control-accessory.entity';
import { PrintControlDispatchLog } from '../paper-control/entities/print-control-dispatch-log.entity';
import { Printer } from '../printers/entities/printer.entity';
import { UnitTechnician } from '../printers/entities/unit-technician.entity';
import { SupabaseModule } from '../../integrations/supabase/supabase.module';
import { OfficialDocsService } from './official-docs.service';
import { OfficialDocsController } from './official-docs.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PrintControlPaperDelivery,
      PrintControlAccessory,
      PrintControlDispatchLog,
      Printer,
      UnitTechnician,
    ]),
    SupabaseModule,
  ],
  controllers: [OfficialDocsController],
  providers: [OfficialDocsService],
  exports: [OfficialDocsService],
})
export class OfficialDocsModule {}
