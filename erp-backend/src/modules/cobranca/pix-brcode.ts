/** CRC16-CCITT-FALSE: poly 0x1021, init 0xFFFF, no reflection, 4 uppercase hex digits. */
export function crc16ccitt(s: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(s, 'utf8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(id: string, value: string): string {
  if (value.length > 99)
    throw new Error(`BR Code field ${id} exceeds 99 chars`);
  return id + String(value.length).padStart(2, '0') + value;
}

export interface BrCodeInput {
  key: string;
  name: string;
  city: string;
  amount?: number; // reais; optional only so the static BCB vector can be built
  txid: string;
  info?: string;
}

export function buildPixBrCode(i: BrCodeInput): string {
  let amount = '';
  if (i.amount !== undefined) {
    if (!Number.isFinite(i.amount) || i.amount <= 0)
      throw new Error('BR Code amount must be a positive number');
    amount = i.amount.toFixed(2);
    if (amount.length > 13) throw new Error('BR Code amount too large');
  }
  const account = tlv(
    '26',
    tlv('00', 'br.gov.bcb.pix') +
      tlv('01', i.key) +
      (i.info ? tlv('02', i.info) : ''),
  );
  const body =
    tlv('00', '01') +
    account +
    tlv('52', '0000') +
    tlv('53', '986') +
    (amount ? tlv('54', amount) : '') +
    tlv('58', 'BR') +
    tlv('59', i.name) +
    tlv('60', i.city) +
    tlv('62', tlv('05', i.txid)) +
    '6304';
  return body + crc16ccitt(body);
}

/** Merchant name/city: ASCII uppercase alnum + space, as banks expect. */
export function normalizePixText(s: string, max: number): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .trim()
    .slice(0, max)
    .trim();
}

export function txidFromId(chargeId: string): string {
  return chargeId.replace(/-/g, '').slice(0, 25);
}

export function isValidTxid(t: string): boolean {
  return t === '***' || /^[A-Za-z0-9]{1,25}$/.test(t);
}
