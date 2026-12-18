import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PrintControlJobLog } from './entities/print-control-job-log.entity';
import { PrintControlUserCounter } from './entities/print-control-user-counter.entity';
import { Printer } from '../printers/entities/printer.entity';
import { Employee } from '../printers/entities/employee.entity';
import { UnitTechnician } from '../printers/entities/unit-technician.entity';
import { PrintersModule } from '../printers/printers.module';
import { KyoceraAccountingService } from './kyocera-accounting.service';
import { KyoceraAccountingController } from './kyocera-accounting.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PrintControlJobLog,
      PrintControlUserCounter,
      Printer,
      Employee,
      UnitTechnician,
    ]),
    PrintersModule,
  ],
  controllers: [KyoceraAccountingController],
  providers: [KyoceraAccountingService],
  exports: [KyoceraAccountingService, TypeOrmModule],
})
export class KyoceraAccountingModule {}
