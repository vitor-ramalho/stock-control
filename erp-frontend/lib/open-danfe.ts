// Opens the DANFE in a new tab. The window is opened synchronously (popup blockers),
// and the server HTML is rendered in a sandboxed iframe with no allow-same-origin and
// no allow-scripts, so DANFE content cannot read this origin's localStorage (tokens).
export async function openDanfe(fetchHtml: () => Promise<string>): Promise<void> {
  const win = window.open('', '_blank');
  if (!win) return;
  win.opener = null;

  const doc = win.document;
  doc.title = 'DANFE';
  doc.body.style.cssText = 'margin:0;font-family:sans-serif';
  const loading = doc.createElement('p');
  loading.textContent = 'Carregando DANFE...';
  doc.body.replaceChildren(loading);

  try {
    const html = await fetchHtml();

    const style = doc.createElement('style');
    style.textContent = '@media print{.danfe-print{display:none}}';
    const button = doc.createElement('button');
    button.className = 'danfe-print';
    button.textContent = 'Imprimir';
    button.style.cssText = 'position:fixed;top:8px;right:24px;z-index:1;padding:4px 12px';

    const frame = doc.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-modals');
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
    frame.srcdoc = html;

    // shortcut: contentWindow.print() is blocked cross-origin (opaque origin) so we fall
    // back to printing the outer window; long multi-page DANFEs may need native Ctrl+P.
    button.onclick = () => {
      try {
        frame.contentWindow?.print();
      } catch {
        win.print();
      }
    };

    doc.head.appendChild(style);
    doc.body.replaceChildren(frame, button);
  } catch (error) {
    doc.title = 'Erro ao abrir DANFE';
    const h1 = doc.createElement('h1');
    h1.textContent = 'Falha ao abrir DANFE';
    const p = doc.createElement('p');
    p.textContent = error instanceof Error ? error.message : 'Falha ao carregar DANFE';
    doc.body.replaceChildren(h1, p);
  }
}
