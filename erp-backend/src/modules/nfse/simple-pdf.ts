/**
 * Minimal text-only PDF (A4, built-in Helvetica, WinAnsi). No dependency: the repo ships no PDF
 * library and a DANFSe here is a plain data sheet. shortcut: no QR code, no images, no wrapping
 * beyond the caller's lines; upgrade to a real PDF lib when the NT 008 layout is required.
 */
export interface PdfLine {
  text: string;
  size?: number;
  bold?: boolean;
}

const escapePdf = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

export function renderSimplePdf(lines: PdfLine[]): Buffer {
  let y = 800;
  const ops = lines
    .map((l) => {
      const size = l.size ?? 10;
      y -= size + 6;
      // Latin1 covers the pt-BR accents under WinAnsiEncoding.
      return `BT /${l.bold ? 'F2' : 'F1'} ${size} Tf 40 ${y} Td (${escapePdf(l.text)}) Tj ET`;
    })
    .join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(ops, 'latin1')} >>\nstream\n${ops}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets
    .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
    .join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
