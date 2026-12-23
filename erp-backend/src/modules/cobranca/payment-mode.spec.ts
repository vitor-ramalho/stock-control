import { resolvePaymentProviderMode } from './payment-mode';

describe('resolvePaymentProviderMode', () => {
  it('defaults to STATIC_PIX, also in production', () => {
    expect(resolvePaymentProviderMode({})).toBe('STATIC_PIX');
    expect(resolvePaymentProviderMode({ NODE_ENV: 'production' })).toBe(
      'STATIC_PIX',
    );
  });
  it('allows STUB outside production', () => {
    expect(resolvePaymentProviderMode({ PAYMENT_PROVIDER_MODE: 'stub' })).toBe(
      'STUB',
    );
  });
  it('refuses STUB in production and unknown modes', () => {
    expect(() =>
      resolvePaymentProviderMode({
        NODE_ENV: 'production',
        PAYMENT_PROVIDER_MODE: 'STUB',
      }),
    ).toThrow(/not allowed in production/);
    expect(() =>
      resolvePaymentProviderMode({ PAYMENT_PROVIDER_MODE: 'ASAAS' }),
    ).toThrow();
  });
});
