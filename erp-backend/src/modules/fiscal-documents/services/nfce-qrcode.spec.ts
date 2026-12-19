import { buildNfceSupl, computeQrCodeHash, extractQrCodeUrl, NfceConfigError } from './nfce-qrcode';

const CHAVE = '31230612345678000190650010000001231000001239';

describe('nfce-qrcode', () => {
  it('computes cHashQRCode matching an independently computed SHA-1 (sha1sum)', () => {
    // printf '%s' '<CHAVE>|2|2|1ABC123SECRETCSC0001' | sha1sum
    expect(computeQrCodeHash(CHAVE, '2', '1', 'ABC123SECRETCSC0001')).toBe(
      '29128D182080E5D8811F71984FA6B382239CC102',
    );
  });

  it('builds the MG homologation QR URL stripping leading zeros from the CSC id', () => {
    const { qrCode, urlChave } = buildNfceSupl({
      uf: 'MG', chave: CHAVE, tpAmb: '2', tpEmis: '1', cscId: '000001', csc: 'ABC123SECRETCSC0001',
    });
    expect(qrCode).toBe(
      `https://hnfce.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml?p=${CHAVE}|2|2|1|29128D182080E5D8811F71984FA6B382239CC102`,
    );
    expect(urlChave).toBe('https://hnfce.fazenda.mg.gov.br/portalnfce');
    expect(extractQrCodeUrl(`<qrCode><![CDATA[${qrCode}]]></qrCode>`)).toBe(qrCode);
  });

  it('rejects unsupported UF and contingency', () => {
    const base = { chave: CHAVE, tpAmb: '2' as const, cscId: '1', csc: 'x' };
    expect(() => buildNfceSupl({ ...base, uf: 'SP', tpEmis: '1' })).toThrow(NfceConfigError);
    expect(() => buildNfceSupl({ ...base, uf: 'MG', tpEmis: '9' })).toThrow(/contingency/);
  });
});
