/* eslint-disable @typescript-eslint/require-await */
import { gunzipSync, gzipSync } from 'zlib';
import { FiscalEnvironment } from '../../fiscal-config/enums/fiscal.enums';
import { encodeDpsRequest, encodeEventRequest } from '../nfse-wire';
import { resolveNfseMode } from '../nfse-mode';
import { NfseCallContext } from '../ports/nfse-authorization.port';
import { NfseHttpRequest, NfseNacionalAdapter } from './nfse-nacional.adapter';
import { NfseStubAdapter } from './nfse-stub.adapter';

const ID =
  'DPS' + '3149309' + '2' + '57411441000101' + '00001' + '000000000000007';
const dps = (desc = 'Serviço') =>
  `<DPS xmlns="x" versao="1.02"><infDPS Id="${ID}"><nDPS>7</nDPS><dCompet>2026-12-21</dCompet><cLocEmi>3149309</cLocEmi>` +
  `<prest><CNPJ>57411441000101</CNPJ></prest><xDescServ>${desc}</xDescServ><vServ>10.00</vServ></infDPS>` +
  `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><Reference URI="#${ID}"/></SignedInfo></Signature></DPS>`;
const ctx = (
  environment = FiscalEnvironment.HOMOLOGATION,
): NfseCallContext => ({
  environment,
  pfx: Buffer.from('pfx'),
  passphrase: 'pw',
});

describe('NfseNacionalAdapter', () => {
  const calls: NfseHttpRequest[] = [];
  const mk = (...responses: { status: number; body: string }[]) =>
    new NfseNacionalAdapter(async (req) => {
      calls.push(req);
      return responses.shift() ?? { status: 500, body: '' };
    });
  beforeEach(() => {
    calls.length = 0;
    delete process.env.NFSE_BASE_URL_PRODUCAO;
    delete process.env.NFSE_BASE_URL_RESTRITA;
  });

  it('POSTs gzip+base64 of the signed DPS to /nfse with the mTLS material and parses the note', async () => {
    const nfse = '<NFSe><infNFSe><nNFSe>15</nNFSe></infNFSe></NFSe>';
    const adapter = mk({
      status: 201,
      body: JSON.stringify({
        chaveAcesso: 'K'.repeat(50),
        nfseXmlGZipB64: gzipSync(nfse).toString('base64'),
      }),
    });
    const res = await adapter.emit(
      ctx(FiscalEnvironment.PRODUCTION),
      ID,
      encodeDpsRequest(dps()),
    );
    expect(res).toMatchObject({
      ok: true,
      chaveAcesso: 'K'.repeat(50),
      nNFSe: '15',
      nfseXml: nfse,
    });
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://sefin.nfse.gov.br/v2/nfse',
      passphrase: 'pw',
    });
    expect(calls[0].pfx.toString()).toBe('pfx');
    const sent = JSON.parse(calls[0].body as string) as {
      dpsXmlGZipB64: string;
    };
    expect(
      gunzipSync(Buffer.from(sent.dpsXmlGZipB64, 'base64')).toString(),
    ).toBe(dps());
  });

  it('honours NFSE_BASE_URL_RESTRITA for homologation', async () => {
    process.env.NFSE_BASE_URL_RESTRITA = 'https://restrita.example/api/';
    await mk({ status: 400, body: '{}' }).emit(
      ctx(),
      ID,
      encodeDpsRequest(dps()),
    );
    expect(calls[0].url).toBe('https://restrita.example/api/nfse');
  });

  it('maps 4xx error lists to a rejection and 5xx to a thrown (unknown) failure', async () => {
    const rejected = await mk({
      status: 400,
      body: JSON.stringify({
        erros: [{ codigo: 'E0625', descricao: 'pAliq não deve ser informado' }],
      }),
    }).emit(ctx(), ID, encodeDpsRequest(dps()));
    expect(rejected).toMatchObject({
      ok: false,
      errors: [{ codigo: 'E0625', descricao: 'pAliq não deve ser informado' }],
    });
    await expect(
      mk({ status: 503, body: '' }).emit(ctx(), ID, encodeDpsRequest(dps())),
    ).rejects.toThrow(/503/);
  });

  it('findByDpsId: HEAD 404 -> null; HEAD 200 -> GET /dps then GET /nfse', async () => {
    expect(
      await mk({ status: 404, body: '' }).findByDpsId(ctx(), ID),
    ).toBeNull();
    calls.length = 0;
    const nfse = '<NFSe><nNFSe>3</nNFSe></NFSe>';
    const res = await mk(
      { status: 200, body: '' },
      { status: 200, body: JSON.stringify({ chaveAcesso: 'C'.repeat(50) }) },
      {
        status: 200,
        body: JSON.stringify({
          nfseXmlGZipB64: gzipSync(nfse).toString('base64'),
        }),
      },
    ).findByDpsId(ctx(), ID);
    expect(res).toMatchObject({
      ok: true,
      nNFSe: '3',
      chaveAcesso: 'C'.repeat(50),
    });
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      `HEAD /SefinNacional/dps/${ID}`,
      `GET /SefinNacional/dps/${ID}`,
      `GET /SefinNacional/nfse/${'C'.repeat(50)}`,
    ]);
  });

  it('cancel POSTs the gzipped event to /nfse/{chave}/eventos', async () => {
    const res = await mk({ status: 200, body: '{}' }).cancel(
      ctx(),
      'K'.repeat(50),
      encodeEventRequest('<pedRegEvento/>'),
    );
    expect(res.ok).toBe(true);
    expect(calls[0].url).toMatch(/\/nfse\/K{50}\/eventos$/);
    const sent = JSON.parse(calls[0].body as string) as Record<string, string>;
    expect(
      gunzipSync(Buffer.from(Object.values(sent)[0], 'base64')).toString(),
    ).toBe('<pedRegEvento/>');
  });
});

describe('NfseStubAdapter', () => {
  it('authorizes a signed DPS with a 50-char chave and incrementing nNFSe, idempotent lookup', async () => {
    const stub = new NfseStubAdapter();
    const a = await stub.emit(ctx(), ID, encodeDpsRequest(dps()));
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.chaveAcesso).toMatch(/^\d{50}$/);
    expect(a.nfseXml).toContain(`<nNFSe>${a.nNFSe}</nNFSe>`);
    const id2 = ID.slice(0, -1) + '8';
    const b = await stub.emit(
      ctx(),
      id2,
      encodeDpsRequest(dps().split(ID).join(id2)),
    );
    expect(b.ok && Number(b.nNFSe)).toBe(Number(a.nNFSe) + 1);
    expect(await stub.findByDpsId(ctx(), ID)).toMatchObject({
      chaveAcesso: a.chaveAcesso,
    });
    expect(await stub.findByDpsId(ctx(), 'nope')).toBeNull();
  });

  it('rejects unsigned DPS, Id mismatch and REJEITAR descriptions', async () => {
    const stub = new NfseStubAdapter();
    expect(
      await stub.emit(
        ctx(),
        ID,
        encodeDpsRequest(dps().replace(/<Signature[\s\S]*<\/Signature>/, '')),
      ),
    ).toMatchObject({ ok: false });
    expect(
      await stub.emit(ctx(), ID.slice(0, -1) + '9', encodeDpsRequest(dps())),
    ).toMatchObject({
      ok: false,
    });
    expect(
      await stub.emit(ctx(), ID, encodeDpsRequest(dps('Teste REJEITAR'))),
    ).toMatchObject({
      ok: false,
      errors: [{ codigo: 'E9999' }],
    });
  });

  it('accepts the real wire format and cancels once', async () => {
    const stub = new NfseStubAdapter();
    const a = await stub.emit(ctx(), ID, encodeDpsRequest(dps()));
    expect(await stub.emit(ctx(), ID, dps())).toMatchObject({
      ok: false,
      errors: [{ codigo: 'E0001' }],
    });
    if (!a.ok) throw new Error('expected ok');
    const ev = `<pedRegEvento><infPedReg><chNFSe>${a.chaveAcesso}</chNFSe><e101101><cMotivo>1</cMotivo></e101101></infPedReg><Signature>x</Signature></pedRegEvento>`;
    expect(
      (await stub.cancel(ctx(), a.chaveAcesso, encodeEventRequest(ev))).ok,
    ).toBe(true);
    expect(
      (await stub.cancel(ctx(), a.chaveAcesso, encodeEventRequest(ev))).ok,
    ).toBe(false);
    expect(
      (
        await stub.cancel(
          ctx(),
          a.chaveAcesso,
          encodeEventRequest(ev.replace('<Signature>x</Signature>', '')),
        )
      ).ok,
    ).toBe(false);
  });
});

describe('resolveNfseMode', () => {
  it('defaults to STUB outside production, NACIONAL in production, and forbids STUB in production', () => {
    expect(resolveNfseMode({ NODE_ENV: 'development' })).toBe('STUB');
    expect(resolveNfseMode({ NODE_ENV: 'production' })).toBe('NACIONAL');
    expect(
      resolveNfseMode({
        NODE_ENV: 'development',
        NFSE_TRANSMISSION_MODE: 'nacional',
      }),
    ).toBe('NACIONAL');
    expect(() =>
      resolveNfseMode({
        NODE_ENV: 'production',
        NFSE_TRANSMISSION_MODE: 'STUB',
      }),
    ).toThrow(/not allowed/);
    expect(() => resolveNfseMode({ NFSE_TRANSMISSION_MODE: 'X' })).toThrow();
  });
});
