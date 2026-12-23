/* eslint-disable @typescript-eslint/no-unused-vars -- signature must match the port so the stub can override it */
import { NotFoundException } from '@nestjs/common';
import { buildPixBrCode } from '../pix-brcode';
import {
  BrCodeRequest,
  PaymentProviderPort,
  WebhookEvent,
} from '../ports/payment-provider.port';

/** Production default: BR Code built locally, no gateway, so no webhook. */
export class StaticPixAdapter extends PaymentProviderPort {
  readonly name: 'STATIC_PIX' | 'STUB' = 'STATIC_PIX';

  createCharge(i: BrCodeRequest) {
    return { brCode: buildPixBrCode(i) };
  }

  cancelCharge(): void {
    // nothing to cancel remotely
  }

  parseWebhook(
    _headers: Record<string, string | string[] | undefined>,
    _rawBody: Buffer | undefined,
  ): WebhookEvent {
    throw new NotFoundException();
  }
}
