import { IntegrationsModule } from '../integrations/integrations.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BackofficeService } from './backoffice.service';
import { NfseModule } from '../nfse/nfse.module';
import { Tenant } from '../tenant/entities/tenant.entity';
import { User } from '../users/entities/user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Tenant, User]),
    IntegrationsModule,
    NfseModule,
  ],
  providers: [BackofficeService],
  exports: [BackofficeService],
})
export class BackofficeModule {}
