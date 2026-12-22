export const NFSE_LAYOUT_VERSION = '1.02';
export const NFSE_VER_APLIC = 'softV-1.0';
export const NFSE_XMLNS = 'http://www.sped.fazenda.gov.br/nfse';
/** DPS series 00001-49999 is reserved for own applications (rule E0010). */
export const NFSE_MAX_OWN_SERIE = 49999;
/** UNCONFIRMED against the official Swagger (taken from community docs); kept in one place. */
export const NFSE_REQUEST_FIELD_DPS = 'dpsXmlGZipB64';
export const NFSE_REQUEST_FIELD_EVENT = 'pedidoRegistroEventoXmlGZipB64';
export const NFSE_RESPONSE_FIELD_NFSE_XML = 'nfseXmlGZipB64';
export const NFSE_CONSULTA_PUBLICA_URL =
  'https://www.nfse.gov.br/ConsultaPublica';

export const NFSE_DEFAULT_BASE_URL_PRODUCAO = 'https://sefin.nfse.gov.br/v2';
// UNCONFIRMED: the v2 path in produção restrita returned 404 on /docs; the restrita host serves
// layout 1.02 XSDs, so the SefinNacional path is the best known value. Override with the env var.
export const NFSE_DEFAULT_BASE_URL_RESTRITA =
  'https://sefin.producaorestrita.nfse.gov.br/SefinNacional';

export const NFSE_CANCEL_EVENT_CODE = '101101';
export const NFSE_CANCEL_REASONS = [1, 2, 9] as const;
export type NfseCancelReason = (typeof NFSE_CANCEL_REASONS)[number];

export class NfseConfigError extends Error {}
