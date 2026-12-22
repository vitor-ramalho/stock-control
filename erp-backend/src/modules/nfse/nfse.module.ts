import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DigitalCertificate } from '../fiscal-config/entities/digital-certificate.entity';
import { Establishment } from '../fiscal-config/entities/establishment.entity';
import { FiscalDocument } from '../fiscal-documents/entities/fiscal-document.entity';
import { FiscalStateHistory } from '../fiscal-documents/entities/fiscal-state-history.entity';
import { FiscalTransmissionAttempt } from '../fiscal-documents/entities/fiscal-transmission-attempt.entity';
import { FiscalEvent } from '../fiscal-documents/entities/fiscal-event.entity';
import { FiscalDocumentsModule } from '../fiscal-documents/fiscal-documents.module';
import { RECURRENCE_NFSE_EMITTER } from '../recurrence/recurrence.types';
import { ServiceOrder } from '../service-orders/entities/service-order.entity';
import { ServiceOrdersModule } from '../service-orders/service-orders.module';
import { NfseNacionalAdapter } from './adapters/nfse-nacional.adapter';
import { NfseStubAdapter } from './adapters/nfse-stub.adapter';
import { EstablishmentNfseConfig } from './entities/establishment-nfse-config.entity';
import { NfseController } from './nfse.controller';
import { NfseService } from './nfse.service';
import { resolveNfseMode } from './nfse-mode';
import { NfseAuthorizationPort } from './ports/nfse-authorization.port';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EstablishmentNfseConfig,
      Establishment,
      DigitalCertificate,
      FiscalDocument,
      FiscalStateHistory,
      FiscalTransmissionAttempt,
      FiscalEvent,
      ServiceOrder,
    ]),
    FiscalDocumentsModule,
    ServiceOrdersModule,
  ],
  controllers: [NfseController],
  providers: [
    NfseService,
    { provide: RECURRENCE_NFSE_EMITTER, useExisting: NfseService },
    {
      provide: NfseAuthorizationPort,
      useFactory: () =>
        resolveNfseMode() === 'STUB'
          ? new NfseStubAdapter()
          : new NfseNacionalAdapter(),
    },
  ],
  exports: [NfseService, RECURRENCE_NFSE_EMITTER],
})
export class NfseModule {}
