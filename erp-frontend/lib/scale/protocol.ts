export const ENQ = 0x05;
const STX = 0x02;
const ETX = 0x03;
const CR = 0x0d;
const MAX_PARTIAL = 64; // a real frame is < 16 bytes; longer leftovers are garbage

export type Frame =
  | { status: "stable"; kg: number }
  | { status: "zero" | "unstable" | "negative" | "overload" | "invalid" };

export type Decimals = 2 | 3;

export function encodeFrame(payload: string): Uint8Array {
  const out = new Uint8Array(payload.length + 2);
  out[0] = STX;
  for (let i = 0; i < payload.length; i++) out[i + 1] = payload.charCodeAt(i);
  out[out.length - 1] = ETX;
  return out;
}

function parsePayload(raw: string, decimals: Decimals): Frame {
  const text = raw.replace(/kg\s*$/i, "").trim();
  const first = text.charAt(0);
  if (first === "I") return { status: "unstable" };
  if (first === "N") return { status: "negative" };
  if (first === "S") return { status: "overload" };
  let kg: number;
  if (/^\d+$/.test(text)) kg = Number(text) / 10 ** decimals;
  else if (/^\d+[.,]\d+$/.test(text)) kg = Number(text.replace(",", "."));
  else return { status: "invalid" };
  kg = Math.round(kg * 1000) / 1000;
  return kg === 0 ? { status: "zero" } : { status: "stable", kg };
}

/** Last complete STX…(ETX|CR) frame in buf; `rest` carries a trailing partial frame to the next chunk. */
export function parseLastFrame(
  buf: Uint8Array,
  decimals: Decimals,
): { frame: Frame | null; rest: Uint8Array } {
  let frame: Frame | null = null;
  let pos = 0;
  for (;;) {
    const stx = buf.indexOf(STX, pos);
    if (stx === -1) return { frame, rest: new Uint8Array(0) };
    let end = -1;
    for (let i = stx + 1; i < buf.length; i++) {
      if (buf[i] === ETX || buf[i] === CR) {
        end = i;
        break;
      }
    }
    if (end === -1) {
      const rest = buf.slice(buf.lastIndexOf(STX));
      return { frame, rest: rest.length > MAX_PARTIAL ? new Uint8Array(0) : rest };
    }
    // a newer STX inside the span means the earlier frame was cut: restart from it
    const inner = buf.lastIndexOf(STX, end);
    const start = inner > stx ? inner : stx;
    frame = parsePayload(String.fromCharCode(...buf.subarray(start + 1, end)), decimals);
    pos = end + 1;
  }
}
