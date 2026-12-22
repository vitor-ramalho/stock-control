/* eslint-disable @typescript-eslint/require-await -- the port is async; the stub is synchronous */
import { gunzipSync } from 'zlib';
import {
  NFSE_REQUEST_FIELD_DPS,
  NFSE_REQUEST_FIELD_EVENT,
} from '../nfse.constants';
import {
  NfseAuthorizationPort,
  NfseCallContext,
  NfseCancelResult,
  NfseEmitResult,
  NfseError,
} from '../ports/nfse-authorization.port';

const tag = (xml: string, name: string) =>
  new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? '';
const reject = (
  descricao: string,
  codigo = 'STUB001',
): { ok: false; errors: NfseError[]; raw: string } => ({
  ok: false,
  errors: [{ codigo, descricao }],
  raw: '{}',
});

/**
 * In-process fake of the Sefin Nacional. It does NOT validate the XSD or the signature value,
 * only the contract shape: gzip+b64 payload, signed DPS, matching Id. State is per process.
 */
export class NfseStubAdapter extends NfseAuthorizationPort {
  private seq = 0;
  private readonly byDps = new Map<
    string,
    Extract<NfseEmitResult, { ok: true }>
  >();
  private readonly canceled = new Set<string>();

  /** Accepts the JSON body the real adapter would send, or the raw signed XML. */
  private static decode(payload: string, field: string): string {
    try {
      const gz = (JSON.parse(payload) as Record<string, string>)[field];
      if (typeof gz === 'string')
        return gunzipSync(Buffer.from(gz, 'base64')).toString('utf8');
    } catch {
      // not JSON: treat as XML
    }
    return payload;
  }

  /** Mirrors the real wire format: callers pass the signed XML, the stub gzips it like the adapter. */
  async emit(
    _ctx: NfseCallContext,
    dpsId: string,
    signedDpsXml: string,
  ): Promise<NfseEmitResult> {
    const xml = NfseStubAdapter.decode(signedDpsXml, NFSE_REQUEST_FIELD_DPS);
    if (!xml.includes('<DPS') || !xml.includes(`<infDPS Id="${dpsId}"`)) {
      return reject('DPS inválida ou Id divergente (E1235)', 'E1235');
    }
    if (!/<Signature[\s>]/.test(xml) || !xml.includes(`URI="#${dpsId}"`)) {
      return reject('DPS sem assinatura referenciando infDPS (E0717)', 'E0717');
    }
    if (xml.includes('REJEITAR'))
      return reject('Rejeição simulada pelo ambiente de teste', 'E9999');
    if (this.byDps.has(dpsId))
      return reject('Já existe NFS-e para esta DPS (E0014)', 'E0014');

    const nNFSe = String(++this.seq);
    const cLoc = tag(xml, 'cLocEmi');
    const cnpj = tag(xml, 'CNPJ');
    const body =
      cLoc +
      '2' +
      '2' +
      cnpj +
      nNFSe.padStart(13, '0') +
      tag(xml, 'dCompet').slice(2, 7).replace('-', '') +
      dpsId.slice(-9);
    const chave =
      body +
      String(body.split('').reduce((a, c) => (a * 7 + Number(c)) % 11, 0) % 10);
    const vServ = tag(xml, 'vServ');
    const nfseXml =
      `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infNFSe Id="NFS${chave}">` +
      `<xLocEmi>STUB</xLocEmi><nNFSe>${nNFSe}</nNFSe><cLocIncid>${cLoc}</cLocIncid>` +
      `<dhProc>${new Date().toISOString()}</dhProc><cStat>100</cStat>` +
      `<valores><vLiq>${vServ}</vLiq></valores>${xml}</infNFSe></NFSe>`;
    const ok = {
      ok: true as const,
      chaveAcesso: chave,
      nNFSe,
      nfseXml,
      raw: '{"stub":true}',
    };
    this.byDps.set(dpsId, ok);
    return ok;
  }

  async findByDpsId(
    _ctx: NfseCallContext,
    dpsId: string,
  ): Promise<NfseEmitResult | null> {
    return this.byDps.get(dpsId) ?? null;
  }

  async cancel(
    _ctx: NfseCallContext,
    chaveAcesso: string,
    signedEventXml: string,
  ): Promise<NfseCancelResult> {
    const xml = NfseStubAdapter.decode(
      signedEventXml,
      NFSE_REQUEST_FIELD_EVENT,
    );
    if (!xml.includes('<e101101>') || !/<Signature[\s>]/.test(xml)) {
      return reject('Evento 101101 inválido ou sem assinatura', 'E1235');
    }
    if (tag(xml, 'chNFSe') !== chaveAcesso)
      return reject('Chave do evento diverge da NFS-e', 'E0800');
    if (!['1', '2', '9'].includes(tag(xml, 'cMotivo')))
      return reject('cMotivo inválido', 'E0801');
    if (this.canceled.has(chaveAcesso))
      return reject('NFS-e já cancelada', 'E0840');
    this.canceled.add(chaveAcesso);
    return { ok: true, raw: '{"stub":true}' };
  }
}
