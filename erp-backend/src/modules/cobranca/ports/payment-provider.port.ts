export interface BrCodeRequest {
  key: string;
  name: string;
  city: string;
  amount: number; // reais
  txid: string;
}

export interface WebhookEvent {
  eventId: string;
  txid: string;
  amountCents: number;
  paidAt: string;
}

export abstract class PaymentProviderPort {
  abstract readonly name: 'STATIC_PIX' | 'STUB';
  /** Builds the payable copia-e-cola for the current amount. */
  abstract createCharge(input: BrCodeRequest): { brCode: string };
  abstract cancelCharge(providerRef: string | null): void;
  /** Authenticates + parses a provider webhook; throws HttpException(401/404) otherwise. */
  abstract parseWebhook(
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer | undefined,
  ): WebhookEvent;
}
