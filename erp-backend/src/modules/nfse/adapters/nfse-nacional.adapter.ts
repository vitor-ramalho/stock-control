import * as https from 'https';
import { gunzipSync, gzipSync } from 'zlib';
import { FiscalEnvironment } from '../../fiscal-config/enums/fiscal.enums';
import {
  NFSE_DEFAULT_BASE_URL_PRODUCAO,
  NFSE_DEFAULT_BASE_URL_RESTRITA,
  NFSE_REQUEST_FIELD_DPS,
  NFSE_REQUEST_FIELD_EVENT,
  NFSE_RESPONSE_FIELD_NFSE_XML,
} from '../nfse.constants';
import {
  NfseAuthorizationPort,
  NfseCallContext,
  NfseCancelResult,
  NfseEmitResult,
  NfseError,
} from '../ports/nfse-authorization.port';

export interface NfseHttpRequest {
  method: 'GET' | 'HEAD' | 'POST';
  url: string;
  body?: string;
  pfx: Buffer;
  passphrase: string;
}
export type NfseHttp = (
  req: NfseHttpRequest,
) => Promise<{ status: number; body: string }>;

export const nfseHttps: NfseHttp = (req) =>
  new Promise((resolve, reject) => {
    const url = new URL(req.url);
    const r = https.request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: req.method,
        headers: {
          Accept: 'application/json',
          ...(req.body
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(req.body),
              }
            : {}),
        },
        pfx: req.pfx,
        passphrase: req.passphrase,
        rejectUnauthorized: true,
        timeout: Number(process.env.NFSE_TIMEOUT_MS || 30000),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    r.on('timeout', () => r.destroy(new Error('NFS-e request timeout')));
    r.on('error', reject);
    if (req.body) r.write(req.body);
    r.end();
  });

const pick = (o: Record<string, unknown>, ...keys: string[]) =>
  keys.map((k) => o[k]).find((v) => v !== undefined);

/** Field names of the response are UNCONFIRMED; both casings are tolerated. */
export function parseNfseErrors(body: string, status: number): NfseError[] {
  try {
    const json = JSON.parse(body) as Record<string, unknown>;
    const list = pick(json, 'erros', 'Erros', 'erro', 'erroes');
    const arr = Array.isArray(list) ? list : list ? [list] : [];
    const errors = arr
      .filter(
        (e): e is Record<string, unknown> =>
          typeof e === 'object' && e !== null,
      )
      .map((e) => ({
        codigo: String(
          (pick(e, 'codigo', 'Codigo') as string | number | undefined) ??
            `HTTP_${status}`,
        ),
        descricao: String(
          (pick(e, 'descricao', 'Descricao', 'mensagem') as
            | string
            | undefined) ?? 'Erro sem descrição',
        ),
      }));
    if (errors.length) return errors;
  } catch {
    // fall through
  }
  return [
    {
      codigo: `HTTP_${status}`,
      descricao: body.slice(0, 300) || 'Resposta sem corpo',
    },
  ];
}

export class NfseNacionalAdapter extends NfseAuthorizationPort {
  constructor(private readonly http: NfseHttp = nfseHttps) {
    super();
  }

  private baseUrl(env: FiscalEnvironment): string {
    const base =
      env === FiscalEnvironment.PRODUCTION
        ? process.env.NFSE_BASE_URL_PRODUCAO || NFSE_DEFAULT_BASE_URL_PRODUCAO
        : process.env.NFSE_BASE_URL_RESTRITA || NFSE_DEFAULT_BASE_URL_RESTRITA;
    return base.replace(/\/+$/, '');
  }

  private call(
    ctx: NfseCallContext,
    method: NfseHttpRequest['method'],
    path: string,
    body?: unknown,
  ) {
    return this.http({
      method,
      url: `${this.baseUrl(ctx.environment)}${path}`,
      body: body === undefined ? undefined : JSON.stringify(body),
      pfx: ctx.pfx,
      passphrase: ctx.passphrase,
    });
  }

  private static gz(xml: string): string {
    return gzipSync(Buffer.from(xml, 'utf8')).toString('base64');
  }

  private static parseNote(raw: string): NfseEmitResult {
    const json = JSON.parse(raw) as Record<string, unknown>;
    const gz = pick(json, NFSE_RESPONSE_FIELD_NFSE_XML, 'nfseXmlGZipB64');
    const chave = pick(json, 'chaveAcesso', 'ChaveAcesso');
    if (typeof gz !== 'string' || typeof chave !== 'string') {
      throw new Error('Resposta da Sefin sem chaveAcesso/XML da NFS-e');
    }
    const nfseXml = gunzipSync(Buffer.from(gz, 'base64')).toString('utf8');
    const nNFSe = /<nNFSe>(\d+)<\/nNFSe>/.exec(nfseXml)?.[1];
    if (!nNFSe) throw new Error('XML da NFS-e sem nNFSe');
    return { ok: true, chaveAcesso: chave, nNFSe, nfseXml, raw };
  }

  async emit(
    ctx: NfseCallContext,
    _dpsId: string,
    signedDpsXml: string,
  ): Promise<NfseEmitResult> {
    const res = await this.call(ctx, 'POST', '/nfse', {
      [NFSE_REQUEST_FIELD_DPS]: NfseNacionalAdapter.gz(signedDpsXml),
    });
    if (res.status >= 500) throw new Error(`Sefin HTTP ${res.status}`);
    if (res.status >= 400)
      return {
        ok: false,
        errors: parseNfseErrors(res.body, res.status),
        raw: res.body,
      };
    return NfseNacionalAdapter.parseNote(res.body);
  }

  async findByDpsId(
    ctx: NfseCallContext,
    dpsId: string,
  ): Promise<NfseEmitResult | null> {
    const head = await this.call(ctx, 'HEAD', `/dps/${dpsId}`);
    if (head.status === 404) return null;
    if (head.status >= 400)
      throw new Error(`Sefin HEAD /dps HTTP ${head.status}`);
    const dps = await this.call(ctx, 'GET', `/dps/${dpsId}`);
    if (dps.status >= 400) throw new Error(`Sefin GET /dps HTTP ${dps.status}`);
    const chave = pick(
      JSON.parse(dps.body) as Record<string, unknown>,
      'chaveAcesso',
      'ChaveAcesso',
    );
    if (typeof chave !== 'string')
      throw new Error('Resposta de /dps sem chaveAcesso');
    const note = await this.call(ctx, 'GET', `/nfse/${chave}`);
    if (note.status >= 400)
      throw new Error(`Sefin GET /nfse HTTP ${note.status}`);
    return NfseNacionalAdapter.parseNote(
      JSON.stringify({
        ...(JSON.parse(note.body) as object),
        chaveAcesso: chave,
      }),
    );
  }

  async cancel(
    ctx: NfseCallContext,
    chaveAcesso: string,
    signedEventXml: string,
  ): Promise<NfseCancelResult> {
    const res = await this.call(ctx, 'POST', `/nfse/${chaveAcesso}/eventos`, {
      [NFSE_REQUEST_FIELD_EVENT]: NfseNacionalAdapter.gz(signedEventXml),
    });
    if (res.status >= 500) throw new Error(`Sefin HTTP ${res.status}`);
    if (res.status >= 400)
      return {
        ok: false,
        errors: parseNfseErrors(res.body, res.status),
        raw: res.body,
      };
    return { ok: true, raw: res.body };
  }
}
