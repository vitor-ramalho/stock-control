import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LocalSecretCipherService } from '../../common/services/local-secret-cipher.service';
import { SecretCipherService } from '../../common/services/secret-cipher.service';
import { LoyaltyModule } from '../loyalty/loyalty.module';
import { ServiceOrdersModule } from '../service-orders/service-orders.module';
import { IntegrationKey } from './entities/integration-key.entity';
import { InboundServiceOrdersController } from './inbound-service-orders.controller';
import { IntegrationKeysController } from './integration-keys.controller';
import { IntegrationKeysService } from './integration-keys.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([IntegrationKey]),
    ServiceOrdersModule,
    LoyaltyModule,
  ],
  controllers: [IntegrationKeysController, InboundServiceOrdersController],
  providers: [
    IntegrationKeysService,
    { provide: SecretCipherService, useClass: LocalSecretCipherService },
  ],
  exports: [IntegrationKeysService],
})
export class IntegrationsModule {}
