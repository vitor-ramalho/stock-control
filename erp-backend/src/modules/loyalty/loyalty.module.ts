import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { LoyaltyCard } from './entities/loyalty-card.entity';
import { LoyaltyProgram } from './entities/loyalty-program.entity';
import { LoyaltyLedgerService } from './loyalty-ledger.service';
import { LoyaltyController } from './loyalty.controller';
import { LoyaltyService } from './loyalty.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([LoyaltyProgram, LoyaltyCard]),
    EntitlementsModule,
  ],
  controllers: [LoyaltyController],
  providers: [LoyaltyService, LoyaltyLedgerService],
  exports: [LoyaltyService, LoyaltyLedgerService],
})
export class LoyaltyModule {}
