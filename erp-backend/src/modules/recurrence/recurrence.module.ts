import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServiceOrdersModule } from '../service-orders/service-orders.module';
import { RecurringContract } from './entities/recurring-contract.entity';
import { RecurringRun } from './entities/recurring-run.entity';
import { RecurrenceController } from './recurrence.controller';
import { RecurrenceJob } from './recurrence.job';
import { RecurrenceService } from './recurrence.service';

// RECURRENCE_NFSE_EMITTER is injected @Optional; see recurrence.types.ts for the wiring point.
@Module({
  imports: [
    TypeOrmModule.forFeature([RecurringContract, RecurringRun]),
    ServiceOrdersModule,
  ],
  controllers: [RecurrenceController],
  providers: [RecurrenceService, RecurrenceJob],
  exports: [RecurrenceService],
})
export class RecurrenceModule {}
