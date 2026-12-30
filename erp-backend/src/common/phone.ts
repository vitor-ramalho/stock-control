/** Digits with country code 55, or null when it cannot be a BR phone. */
export function normalizePhone(raw: string | null | undefined): string | null {
  const d = (raw ?? '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d;
  return null;
}

/**
 * The single E.164 normalizer for BR mobile numbers (Fidelidade: enrollment, PDV hook, inbound):
 * "+55DD9XXXXXXXX", or null when it is not a mobile.
 */
export function brMobileE164(raw: string | null | undefined): string | null {
  const d = normalizePhone(raw);
  return d && /^55[1-9]{2}9\d{8}$/.test(d) ? `+${d}` : null;
}
