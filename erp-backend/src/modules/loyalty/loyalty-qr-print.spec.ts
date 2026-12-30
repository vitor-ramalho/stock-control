import { qrPdf, qrPng, qrScanUrl } from './loyalty-qr-print';

describe('printed QR (v1.3)', () => {
  const url = qrScanUrl('cafe', 'k'.repeat(43));

  it('scan URL: static front, slug + key in the query', () => {
    expect(url).toMatch(/\/f\?e=cafe&q=k{43}$/);
  });

  // ~5 s under jest's VM for 1200 px (0.2 s on the real server: curl on the dev API).
  it('qr.png is a real PNG', async () => {
    const png = await qrPng(url);
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  }, 20_000);

  it('qr.pdf: %PDF header, every xref offset points at its object, startxref at xref, %%EOF', () => {
    const pdf = qrPdf({
      url,
      programName: 'Clube (do) Café \\ Praça',
      tenantName: 'Café da Praça',
      color: '#7c2d12',
    });
    expect(pdf.length).toBeGreaterThan(1000);
    const s = pdf.toString('latin1');
    expect(s.startsWith('%PDF-1.4\n')).toBe(true);
    expect(s.endsWith('%%EOF\n')).toBe(true);

    const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)?.[1]);
    expect(s.slice(startxref, startxref + 4)).toBe('xref');
    const [, count] = /^xref\n0 (\d+)\n/.exec(s.slice(startxref)) ?? [];
    const entries = s
      .slice(startxref)
      .split('\n')
      .slice(3, 2 + Number(count));
    expect(entries).toHaveLength(6);
    entries.forEach((e, i) => {
      const off = Number(e.slice(0, 10));
      expect(s.slice(off, off + `${i + 1} 0 obj`.length)).toBe(
        `${i + 1} 0 obj`,
      );
    });

    // Content stream length is exact; text is escaped (parentheses, backslash) and WinAnsi (accents).
    const [, len] = /<< \/Length (\d+) >>\nstream\n/.exec(s) ?? [];
    const body = s.slice(s.indexOf('stream\n') + 7, s.indexOf('\nendstream'));
    expect(body.length).toBe(Number(len));
    expect(body).toContain('(Clube \\(do\\) Caf\\351 \\\\ Pra\\347a) Tj');
    expect(body).toContain('(Aponte a c\\342mera e ganhe pontos) Tj');
  });
});
