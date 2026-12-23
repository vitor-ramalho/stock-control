import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FinancialCategory } from './entities/financial-category.entity';
import { FinancialTitle } from './entities/financial-title.entity';
import { FinancialTitlePayment } from './entities/financial-title-payment.entity';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FinancialCategory,
      FinancialTitle,
      FinancialTitlePayment,
    ]),
  ],
  controllers: [FinanceController],
  providers: [FinanceService],
  exports: [FinanceService],
})
export class FinanceModule {}
