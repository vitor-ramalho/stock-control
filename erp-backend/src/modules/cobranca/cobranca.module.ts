import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { FinanceModule } from '../finance/finance.module';
import { StaticPixAdapter } from './adapters/static-pix.adapter';
import { StubPaymentAdapter } from './adapters/stub.adapter';
import { ChargeRemindersService } from './charge-reminders.service';
import { ChargeSettingsService } from './charge-settings.service';
import { ChargesController } from './charges.controller';
import { ChargesService } from './charges.service';
import { ChargeReminder } from './entities/charge-reminder.entity';
import { ChargeSettings } from './entities/charge-settings.entity';
import { Charge } from './entities/charge.entity';
import { resolvePaymentProviderMode } from './payment-mode';
import { PaymentProviderPort } from './ports/payment-provider.port';
import { PublicChargesController } from './public-charges.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Charge, ChargeSettings, ChargeReminder]),
    FinanceModule,
    EntitlementsModule,
  ],
  controllers: [ChargesController, PublicChargesController],
  providers: [
    ChargesService,
    ChargeSettingsService,
    ChargeRemindersService,
    {
      provide: PaymentProviderPort,
      useFactory: () =>
        resolvePaymentProviderMode() === 'STUB'
          ? new StubPaymentAdapter(process.env.PAYMENT_STUB_SECRET ?? '')
          : new StaticPixAdapter(),
    },
  ],
})
export class CobrancaModule {}
