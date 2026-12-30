import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { LoyaltyCard } from './entities/loyalty-card.entity';
import { LoyaltyProgram } from './entities/loyalty-program.entity';
import { LoyaltyHooksService } from './loyalty-hooks.service';
import { LoyaltyLedgerService } from './loyalty-ledger.service';
import { ApplePassService } from './apple-pass.service';
import { GoogleWalletService } from './google-wallet.service';
import { LoyaltyController } from './loyalty.controller';
import { WalletOutboxWorker } from './wallet-outbox.worker';
import { PassKitController } from './passkit.controller';
import { PublicLoyaltyController } from './public-loyalty.controller';
import { LoyaltyService } from './loyalty.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([LoyaltyProgram, LoyaltyCard]),
    EntitlementsModule,
  ],
  controllers: [LoyaltyController, PublicLoyaltyController, PassKitController],
  providers: [
    LoyaltyService,
    LoyaltyLedgerService,
    GoogleWalletService,
    ApplePassService,
    WalletOutboxWorker,
    LoyaltyHooksService,
  ],
  exports: [LoyaltyService, LoyaltyLedgerService, LoyaltyHooksService],
})
export class LoyaltyModule {}
