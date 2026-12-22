import { FiscalEnvironment } from '../../fiscal-config/enums/fiscal.enums';

export interface NfseCallContext {
  environment: FiscalEnvironment;
  pfx: Buffer;
  passphrase: string;
}

export interface NfseError {
  codigo: string;
  descricao: string;
}

export type NfseEmitResult =
  | {
      ok: true;
      chaveAcesso: string;
      nNFSe: string;
      nfseXml: string;
      raw: string;
    }
  | { ok: false; errors: NfseError[]; raw: string };

export type NfseCancelResult =
  | { ok: true; raw: string }
  | { ok: false; errors: NfseError[]; raw: string };

/**
 * `requestBody` is the final national JSON body (see nfse-wire.ts), identical for every adapter.
 * Methods resolve with `ok:false` for business rejections (the gov answered with errors) and
 * THROW for transport/5xx failures, where the outcome is unknown and the DPS must be re-queried.
 */
export abstract class NfseAuthorizationPort {
  abstract emit(
    ctx: NfseCallContext,
    dpsId: string,
    requestBody: string,
  ): Promise<NfseEmitResult>;
  /** HEAD /dps/{id} then fetch the note; null when the DPS was never processed. */
  abstract findByDpsId(
    ctx: NfseCallContext,
    dpsId: string,
  ): Promise<NfseEmitResult | null>;
  abstract cancel(
    ctx: NfseCallContext,
    chaveAcesso: string,
    requestBody: string,
  ): Promise<NfseCancelResult>;
}
