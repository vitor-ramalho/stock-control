import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { safeEqualHex } from '../../integrations/signature';
import { toCents } from '../../finance/money';
import { WebhookEvent } from '../ports/payment-provider.port';
import { StaticPixAdapter } from './static-pix.adapter';

/** Dev/test gateway: same BR Code, plus a webhook authenticated by a shared secret header. */
export class StubPaymentAdapter extends StaticPixAdapter {
  readonly name = 'STUB';

  constructor(private readonly secret: string) {
    super();
  }

  parseWebhook(
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer | undefined,
  ): WebhookEvent {
    const presented = headers['x-stub-secret'];
    if (
      !this.secret ||
      typeof presented !== 'string' ||
      !safeEqualHex(presented, this.secret)
    )
      throw new UnauthorizedException('Credenciais inválidas');
    let b: Record<string, unknown>;
    try {
      b = JSON.parse(rawBody?.toString('utf8') ?? '') as Record<
        string,
        unknown
      >;
    } catch {
      throw new BadRequestException('Corpo inválido');
    }
    const { eventId, txid, amount, paidAt } = b;
    if (
      typeof eventId !== 'string' ||
      !eventId ||
      eventId.length > 100 ||
      typeof txid !== 'string' ||
      typeof amount !== 'number' ||
      !(amount > 0) ||
      typeof paidAt !== 'string' ||
      Number.isNaN(Date.parse(paidAt))
    )
      throw new BadRequestException('Corpo inválido');
    return { eventId, txid, amountCents: toCents(amount), paidAt };
  }
}
