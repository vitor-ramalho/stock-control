import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CashRegister } from '../cash-register/entities/cash-register.entity';
import { FinanceModule } from '../finance/finance.module';
import { FinancialEntryModule } from '../financial-entry/financial-entry.module';
import { ServiceOrder } from './entities/service-order.entity';
import { ServiceOrderItem } from './entities/service-order-item.entity';
import { TenantSequence } from './entities/tenant-sequence.entity';
import { SequenceService } from './sequence.service';
import { ServiceOrdersController } from './service-orders.controller';
import { ServiceOrdersService } from './service-orders.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ServiceOrder,
      ServiceOrderItem,
      TenantSequence,
      CashRegister,
    ]),
    FinancialEntryModule,
    FinanceModule,
  ],
  controllers: [ServiceOrdersController],
  providers: [ServiceOrdersService, SequenceService],
  exports: [ServiceOrdersService, SequenceService],
})
export class ServiceOrdersModule {}
