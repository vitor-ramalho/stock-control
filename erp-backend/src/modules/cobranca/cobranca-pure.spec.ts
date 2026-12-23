import {
  buildPixBrCode,
  crc16ccitt,
  isValidTxid,
  normalizePixText,
  txidFromId,
} from './pix-brcode';
import { normalizePixKey } from './pix-key';
import { allocatePayment, computeLateFees } from './late-fees';
import { resolveChargeState } from './charge-state';
import {
  buildWaUrl,
  dueWindowFor,
  normalizePhone,
  offsetFor,
  reminderKind,
  renderTemplate,
} from './reminders';

// Plan's BCB-style static example (from memory). Only the CRC is derived here; equality with the
// official manual text is UNCONFIRMED (PDF not available offline).
const PLAN_VECTOR =
  '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D';

describe('pix-brcode', () => {
  it('CRC16-CCITT-FALSE check value for "123456789" is 29B1', () => {
    expect(crc16ccitt('123456789')).toBe('29B1');
  });
  it('recomputed CRC of the plan payload is 1D3D and the builder reproduces it', () => {
    expect(crc16ccitt(PLAN_VECTOR.slice(0, -4))).toBe('1D3D');
    expect(
      buildPixBrCode({
        key: '123e4567-e12b-12d1-a456-426655440000',
        name: 'Fulano de Tal',
        city: 'BRASILIA',
        txid: '***',
      }),
    ).toBe(PLAN_VECTOR);
  });
  it('emits amount as 2 decimals, valid CRC and TLV structure', () => {
    const code = buildPixBrCode({
      key: '11222333000181',
      name: 'OFICINA',
      city: 'PEDRO LEOPOLDO',
      amount: 1234.5,
      txid: 'abc123',
    });
    expect(code).toContain('54071234.50');
    expect(crc16ccitt(code.slice(0, -4))).toBe(code.slice(-4));
    let i = 0;
    while (i < code.length) i += 4 + Number(code.slice(i + 2, i + 4));
    expect(i).toBe(code.length);
  });
  it('rejects bad amounts and oversize fields', () => {
    const base = { key: 'k', name: 'N', city: 'C', txid: 't' };
    for (const amount of [0, -1, NaN, Infinity, 1e10])
      expect(() => buildPixBrCode({ ...base, amount })).toThrow();
    expect(() => buildPixBrCode({ ...base, name: 'x'.repeat(100) })).toThrow();
  });
  it('normalizePixText and txid', () => {
    expect(normalizePixText('Padaria São João Ltda ME', 25)).toBe(
      'PADARIA SAO JOAO LTDA ME',
    );
    expect(normalizePixText('São Gonçalo do Rio Abaixo', 15)).toBe(
      'SAO GONCALO DO',
    );
    const t = txidFromId('123e4567-e12b-12d1-a456-426655440000');
    expect(t).toHaveLength(25);
    expect(isValidTxid(t)).toBe(true);
    expect(isValidTxid('***')).toBe(true);
    expect(isValidTxid('a-b')).toBe(false);
  });
});

describe('pix-key', () => {
  it('validates each type', () => {
    expect(normalizePixKey('cpf', '529.982.247-25')).toBe('52998224725');
    expect(normalizePixKey('cpf', '111.111.111-11')).toBeNull();
    expect(normalizePixKey('cpf', '529.982.247-24')).toBeNull();
    expect(normalizePixKey('cnpj', '11.222.333/0001-81')).toBe(
      '11222333000181',
    );
    expect(normalizePixKey('cnpj', '11222333000182')).toBeNull();
    expect(normalizePixKey('email', ' Foo@Bar.com ')).toBe('foo@bar.com');
    expect(normalizePixKey('email', 'foo@bar')).toBeNull();
    expect(normalizePixKey('telefone', '+5537999998888')).toBe(
      '+5537999998888',
    );
    expect(normalizePixKey('telefone', '37999998888')).toBeNull();
    expect(normalizePixKey('evp', '123E4567-E12B-12D1-A456-426655440000')).toBe(
      '123e4567-e12b-12d1-a456-426655440000',
    );
    expect(normalizePixKey('evp', 'nope')).toBeNull();
  });
});

describe('late-fees', () => {
  it('2% fine + 1%/month interest for 15 days on R$100 = 200 + 50 cents', () => {
    expect(computeLateFees(10000, 15, 2, 1)).toEqual({
      fineCents: 200,
      interestCents: 50,
      totalCents: 250,
    });
  });
  it('rounds half up and ignores non-late', () => {
    expect(computeLateFees(50, 1, 1, 0).fineCents).toBe(1); // 0.5 -> 1
    expect(computeLateFees(10000, 0, 2, 1).totalCents).toBe(0);
  });
  it('allocatePayment: principal first, excess to fees, rejects above total', () => {
    expect(allocatePayment(5000, 10000, 250)).toEqual({
      principalCents: 5000,
      feeCents: 0,
    });
    expect(allocatePayment(10250, 10000, 250)).toEqual({
      principalCents: 10000,
      feeCents: 250,
    });
    expect(allocatePayment(10251, 10000, 250)).toBeNull();
    expect(allocatePayment(0, 10000, 250)).toBeNull();
  });
});

describe('resolveChargeState', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const future = new Date('2026-12-30T00:00:00Z');
  const past = new Date('2026-12-01T00:00:00Z');
  it.each([
    ['ativa', future, 'aberto', 'ativa'],
    ['ativa', past, 'aberto', 'expirada'],
    ['ativa', future, 'pago', 'paga'],
    ['ativa', future, 'cancelado', 'cancelada'],
    ['cancelada', future, 'pago', 'cancelada'],
    ['paga', past, 'pago', 'paga'],
  ] as const)(
    'charge %s exp %s title %s -> %s',
    (status, expiresAt, ts, expected) => {
      expect(
        resolveChargeState({ status, expiresAt }, { status: ts }, now),
      ).toBe(expected);
    },
  );
});

describe('reminders', () => {
  it('offset uses America/Sao_Paulo day (23:30 local is still the same day in UTC+0 next day)', () => {
    expect(offsetFor('2026-12-20', new Date('2026-12-23T12:00:00Z'))).toBe(3);
    expect(offsetFor('2026-12-26', new Date('2026-12-23T12:00:00Z'))).toBe(-3);
    // 23:30 BRT on 12-23 = 02:30Z on 12-24 -> still local 12-23
    expect(offsetFor('2026-12-23', new Date('2026-12-24T02:30:00Z'))).toBe(0);
  });
  it('kind, window, phone, template, wa.me', () => {
    expect(reminderKind(-3)).toBe('antes');
    expect(reminderKind(0)).toBe('hoje');
    expect(reminderKind(7)).toBe('atraso');
    expect(
      dueWindowFor([-3, 0, 3, 7], new Date('2026-12-23T12:00:00Z')),
    ).toEqual({ dueFrom: '2026-12-16', dueTo: '2026-12-26' });
    expect(normalizePhone('(37) 99999-8888')).toBe('5537999998888');
    expect(normalizePhone('+55 37 3333-4444')).toBe('553733334444');
    expect(normalizePhone('1234')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
    const text = renderTemplate('Olá {nome}, {valor} em {vencimento}: {link}', {
      nome: 'Ana Souza',
      valor: 450,
      vencimento: '2026-12-13',
      link: 'https://x/pagar?t=a',
    });
    expect(text.replace(/\u00a0/g, ' ')).toBe(
      'Olá Ana, R$ 450,00 em 13/12/2026: https://x/pagar?t=a',
    );
    expect(buildWaUrl('37999998888', 'oi tudo?')).toBe(
      'https://wa.me/5537999998888?text=oi%20tudo%3F',
    );
    expect(buildWaUrl(null, 'x')).toBeNull();
  });
});
