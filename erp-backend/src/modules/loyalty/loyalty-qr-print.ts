import * as QRCode from 'qrcode';

/** v1.3 printed QR: the URL a customer's camera opens (static front, so slug + key go in the query). */
export function qrScanUrl(slug: string, qrKey: string): string {
  const base = (
    process.env.LOYALTY_PUBLIC_WEB_URL ||
    process.env.FRONTEND_URL ||
    'http://localhost:3001'
  ).replace(/\/$/, '');
  return `${base}/f?e=${encodeURIComponent(slug)}&q=${encodeURIComponent(qrKey)}`;
}

/** High-resolution QR only (no text: the backend has no raster font); the poster is the PDF. */
export function qrPng(url: string): Promise<Buffer> {
  return QRCode.toBuffer(url, {
    type: 'png',
    width: 1200,
    margin: 4,
    errorCorrectionLevel: 'M',
  });
}

/** PDF string literal in WinAnsi (latin-1 covers Portuguese); anything else becomes "?". */
function pdfText(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 63;
    if (ch === '(' || ch === ')' || ch === '\\') out += `\\${ch}`;
    else if (c >= 32 && c < 127) out += ch;
    else if (c >= 160 && c <= 255) out += `\\${c.toString(8).padStart(3, '0')}`;
    else out += '?';
  }
  return `(${out})`;
}

function rgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return [0, 0, 0];
  return [m[1], m[2], m[3]].map((h) => parseInt(h, 16) / 255) as [
    number,
    number,
    number,
  ];
}

// shortcut: average Helvetica glyph widths (em) for centering/wrapping; embed AFM widths if a layout looks off.
const AVG = { regular: 0.45, bold: 0.51 }; // measured on a macOS render of the poster
const textWidth = (s: string, size: number, bold: boolean) =>
  s.length * size * (bold ? AVG.bold : AVG.regular);

function wrap(s: string, size: number, bold: boolean, maxW: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && textWidth(next, size, bold) > maxW) {
      lines.push(cur);
      cur = word;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * A5 poster, ready to print: program colour band with its name, the QR drawn as vectors (sharp at any
 * printer resolution) and "Aponte a câmera e ganhe pontos". Hand-written PDF 1.4, no dependency.
 * shortcut: no logo (embedding remote PNGs with alpha needs an image library), add it with one.
 */
export function qrPdf(p: {
  url: string;
  programName: string;
  tenantName: string;
  color: string;
}): Buffer {
  const W = 420;
  const H = 595; // A5 in points
  const ops: string[] = [];
  const [r, g, b] = rgb(p.color);
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 0.6;
  const centered = (s: string, y: number, size: number, bold: boolean) =>
    `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${((W - textWidth(s, size, bold)) / 2).toFixed(1)} ${y} Td ${pdfText(s)} Tj ET`;

  // Colour band with the program name (up to 2 lines, shrinking if needed).
  ops.push(
    `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg 0 ${H - 130} ${W} 130 re f`,
  );
  let size = 28;
  let lines = wrap(p.programName, size, true, W - 48);
  while (lines.length > 2 && size > 16) {
    size -= 2;
    lines = wrap(p.programName, size, true, W - 48);
  }
  ops.push(light ? '0 0 0 rg' : '1 1 1 rg');
  const top = H - 65 + ((lines.length - 1) * size * 1.15) / 2;
  lines.slice(0, 2).forEach((l, i) => {
    ops.push(
      centered(l, Math.round(top - i * size * 1.15 - size / 3), size, true),
    );
  });

  // QR modules as filled squares.
  const qr = QRCode.create(p.url, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const side = 290;
  const cell = side / n;
  const x0 = (W - side) / 2;
  const y0 = 150;
  ops.push('0 0 0 rg');
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (qr.modules.get(row, col)) {
        ops.push(
          `${(x0 + col * cell).toFixed(2)} ${(y0 + (n - 1 - row) * cell).toFixed(2)} ${cell.toFixed(2)} ${cell.toFixed(2)} re`,
        );
      }
    }
  }
  ops.push('f');

  ops.push('0.1 0.1 0.1 rg');
  ops.push(centered('Aponte a câmera e ganhe pontos', 105, 20, true));
  ops.push('0.4 0.4 0.4 rg');
  ops.push(centered(p.tenantName.slice(0, 60), 60, 12, false));
  ops.push(centered('Cartão Fidelidade digital · softV', 40, 9, false));

  const content = ops.join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets
    .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
    .join('');
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
