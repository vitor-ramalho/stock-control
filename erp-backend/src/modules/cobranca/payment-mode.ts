export type PaymentProviderMode = 'STATIC_PIX' | 'STUB';

/** STUB is forbidden in production (mirrors resolveNfseMode); STATIC_PIX is the default everywhere. */
export function resolvePaymentProviderMode(
  env: NodeJS.ProcessEnv = process.env,
): PaymentProviderMode {
  const mode = (env.PAYMENT_PROVIDER_MODE || 'STATIC_PIX').toUpperCase();
  if (mode !== 'STATIC_PIX' && mode !== 'STUB') {
    throw new Error(
      `PAYMENT_PROVIDER_MODE must be STATIC_PIX or STUB (got "${mode}")`,
    );
  }
  if (mode === 'STUB' && env.NODE_ENV === 'production') {
    throw new Error('PAYMENT_PROVIDER_MODE=STUB is not allowed in production');
  }
  return mode;
}
