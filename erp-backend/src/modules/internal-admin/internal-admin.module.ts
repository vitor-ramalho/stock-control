import { Module } from '@nestjs/common';
import { BackofficeModule } from '../backoffice/backoffice.module';
import { FiscalDocumentsModule } from '../fiscal-documents/fiscal-documents.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { LoyaltyModule } from '../loyalty/loyalty.module';
import { NfseModule } from '../nfse/nfse.module';
import { InternalAdminController } from './internal-admin.controller';
import { InternalAdminService } from './internal-admin.service';

@Module({
  imports: [
    BackofficeModule,
    IntegrationsModule,
    NfseModule,
    FiscalDocumentsModule,
    LoyaltyModule,
  ],
  controllers: [InternalAdminController],
  providers: [InternalAdminService],
})
export class InternalAdminModule {}
