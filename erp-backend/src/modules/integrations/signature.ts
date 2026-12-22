import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

export const MAX_SKEW_SECONDS = 300;

export const generateKey = () =>
  `sk_live_${randomBytes(32).toString('base64url')}`;
export const keyPrefix = (key: string) => key.slice(0, 12);
export const hashKey = (key: string) =>
  createHash('sha256').update(key).digest('hex');
export const sign = (key: string, ts: string, rawBody: string) =>
  createHmac('sha256', key).update(`${ts}.${rawBody}`).digest('hex');

export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

export function verifySignature(
  key: string,
  ts: string | undefined,
  signature: string | undefined,
  rawBody: string,
  nowMs = Date.now(),
): boolean {
  if (!ts || !signature || !/^\d{1,12}$/.test(ts)) return false;
  if (Math.abs(nowMs / 1000 - Number(ts)) > MAX_SKEW_SECONDS) return false;
  return safeEqualHex(sign(key, ts, rawBody), signature);
}
