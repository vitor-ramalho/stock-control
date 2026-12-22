import {
  generateKey,
  hashKey,
  keyPrefix,
  safeEqualHex,
  sign,
  verifySignature,
} from './signature';

describe('integration signature', () => {
  const key = generateKey();
  const body = '{"a":1}';
  const now = 1_800_000_000_000;
  const ts = String(now / 1000);

  it('generates sk_live_ keys with 12-char prefix and 64-hex hash', () => {
    expect(key).toMatch(/^sk_live_[\w-]{43}$/);
    expect(keyPrefix(key)).toHaveLength(12);
    expect(hashKey(key)).toMatch(/^[0-9a-f]{64}$/);
    expect(generateKey()).not.toBe(key);
  });

  it('accepts a valid signature', () => {
    expect(verifySignature(key, ts, sign(key, ts, body), body, now)).toBe(true);
  });

  it('rejects tampered body, wrong key, missing parts, non-numeric ts', () => {
    const sig = sign(key, ts, body);
    expect(verifySignature(key, ts, sig, '{"a":2}', now)).toBe(false);
    expect(verifySignature(generateKey(), ts, sig, body, now)).toBe(false);
    expect(verifySignature(key, ts, undefined, body, now)).toBe(false);
    expect(verifySignature(key, 'abc', sig, body, now)).toBe(false);
  });

  it('enforces 300s skew in both directions', () => {
    const old = String(now / 1000 - 301);
    const future = String(now / 1000 + 301);
    const edge = String(now / 1000 - 300);
    expect(verifySignature(key, old, sign(key, old, body), body, now)).toBe(
      false,
    );
    expect(
      verifySignature(key, future, sign(key, future, body), body, now),
    ).toBe(false);
    expect(verifySignature(key, edge, sign(key, edge, body), body, now)).toBe(
      true,
    );
  });

  it('safeEqualHex handles length mismatch without throwing', () => {
    expect(safeEqualHex('ab', 'abcd')).toBe(false);
    expect(safeEqualHex('abcd', 'abcd')).toBe(true);
  });
});
