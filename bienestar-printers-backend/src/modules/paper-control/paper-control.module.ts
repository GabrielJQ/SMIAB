import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PrintControlAccessory } from './entities/print-control-accessory.entity';
import { PrintControlPaperBatch } from './entities/print-control-paper-batch.entity';
import { PrintControlPaperDelivery } from './entities/print-control-paper-delivery.entity';
import { PrintControlDispatchLog } from './entities/print-control-dispatch-log.entity';
import { Printer } from '../printers/entities/printer.entity';
import { PrintersModule } from '../printers/printers.module';
import { PaperControlService } from './paper-control.service';
import { PaperControlController } from './paper-control.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PrintControlAccessory,
      PrintControlPaperBatch,
      PrintControlPaperDelivery,
      PrintControlDispatchLog,
      Printer,
    ]),
    PrintersModule,
  ],
  controllers: [PaperControlController],
  providers: [PaperControlService],
  exports: [PaperControlService, TypeOrmModule],
})
export class PaperControlModule {}
