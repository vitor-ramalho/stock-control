import { gunzipSync, gzipSync } from 'zlib';
import {
  NFSE_REQUEST_FIELD_DPS,
  NFSE_REQUEST_FIELD_EVENT,
} from './nfse.constants';

const encode = (field: string, xml: string) =>
  JSON.stringify({
    [field]: gzipSync(Buffer.from(xml, 'utf8')).toString('base64'),
  });

/** Single source of the national request bodies: {field: base64(gzip(signedXml))}. */
export const encodeDpsRequest = (signedXml: string) =>
  encode(NFSE_REQUEST_FIELD_DPS, signedXml);
export const encodeEventRequest = (signedXml: string) =>
  encode(NFSE_REQUEST_FIELD_EVENT, signedXml);

/** Strict inverse used by the stub: throws if the body is not the wire format. */
export function decodeRequest(body: string, field: string): string {
  const gz = (JSON.parse(body) as Record<string, unknown>)[field];
  if (typeof gz !== 'string') throw new Error(`Corpo sem o campo ${field}`);
  return gunzipSync(Buffer.from(gz, 'base64')).toString('utf8');
}
