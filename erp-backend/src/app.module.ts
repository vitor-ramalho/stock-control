import { ClassSerializerInterceptor, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { EntitlementsModule } from './modules/entitlements/entitlements.module';
import { TenantModule } from './modules/tenant/tenant.module';
import { UsersModule } from './modules/users/users.module';
import { AuthModule } from './modules/auth/auth.module';
import { ProductsModule } from './modules/products/products.module';
import { StockModule } from './modules/stock/stock.module';
import { CashRegisterModule } from './modules/cash-register/cash-register.module';
import { FinancialEntryModule } from './modules/financial-entry/financial-entry.module';
import { PosModule } from './modules/pos/pos.module';
import { BackofficeModule } from './modules/backoffice/backoffice.module';
import { CustomersModule } from './modules/customers/customers.module';
import { ReportsModule } from './modules/reports/reports.module';
import { FiscalConfigModule } from './modules/fiscal-config/fiscal-config.module';
import { FiscalDocumentsModule } from './modules/fiscal-documents/fiscal-documents.module';
import { NfseModule } from './modules/nfse/nfse.module';
import { ServiceOrdersModule } from './modules/service-orders/service-orders.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { RecurrenceModule } from './modules/recurrence/recurrence.module';
import { FinanceModule } from './modules/finance/finance.module';
import { CobrancaModule } from './modules/cobranca/cobranca.module';
import { LoyaltyModule } from './modules/loyalty/loyalty.module';
import { InternalAdminModule } from './modules/internal-admin/internal-admin.module';

import { validateEnv } from './config/env.validation';

const nodeEnv = process.env.NODE_ENV || 'development';
const envFilePath = [
  `.env.${nodeEnv}.local`,
  `.env.${nodeEnv}`,
  '.env.local',
  '.env',
];

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath,
      validate: validateEnv,
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get('DB_HOST'),
        port: configService.get('DB_PORT'),
        username: configService.get('DB_USERNAME'),
        password: configService.get('DB_PASSWORD'),
        database: configService.get('DB_DATABASE'),
        entities: [__dirname + '/**/*.entity{.ts,.js}'],
        extra: { options: '-c timezone=UTC' },
        synchronize: false,
        logging: configService.get('NODE_ENV') === 'development',
      }),
      inject: [ConfigService],
    }),
    EntitlementsModule,
    TenantModule,
    UsersModule,
    AuthModule,
    ProductsModule,
    StockModule,
    CashRegisterModule,
    FinancialEntryModule,
    PosModule,
    BackofficeModule,
    CustomersModule,
    ReportsModule,
    FiscalConfigModule,
    FiscalDocumentsModule,
    ServiceOrdersModule,
    NfseModule,
    IntegrationsModule,
    RecurrenceModule,
    FinanceModule,
    CobrancaModule,
    LoyaltyModule,
    InternalAdminModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Applies @Exclude() on entities (e.g. User.password) to every response.
    { provide: APP_INTERCEPTOR, useClass: ClassSerializerInterceptor },
  ],
})
export class AppModule {}
