'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { CheckCircle2, Copy, Loader2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PublicCharge } from '@/types/cobranca';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api';
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dateBr = (ymd: string) => ymd.slice(0, 10).split('-').reverse().join('/');

class HttpError extends Error {
  constructor(readonly status: number) {
    super(String(status));
  }
}

// Bare fetch: lib/api.ts logs the user out on 401, and this page has no session.
async function fetchCharge(token: string): Promise<PublicCharge> {
  const res = await fetch(`${API_URL}/public/charges/${encodeURIComponent(token)}`, {
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  });
  if (!res.ok) throw new HttpError(res.status);
  return res.json();
}

function Shell({ tenant, children }: { tenant?: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col px-4 py-6">
      <header className="mb-6 text-center">
        <h1 className="text-xl font-semibold">{tenant ?? 'Pagamento'}</h1>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="mt-8 text-center text-xs text-muted-foreground">Powered by softV</footer>
    </main>
  );
}

function Notice({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border p-8 text-center" role="status">
      {icon}
      <p className="text-lg font-medium">{title}</p>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

function PixQr({ brCode }: { brCode: string }) {
  const qr = useQuery({
    queryKey: ['pagar-qr', brCode],
    queryFn: () => QRCode.toDataURL(brCode, { margin: 1, width: 280, errorCorrectionLevel: 'M' }),
    staleTime: Infinity,
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(brCode);
      toast.success('Código PIX copiado');
    } catch {
      toast.error('Não foi possível copiar. Selecione o código e copie manualmente.');
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex h-72 items-center justify-center rounded-lg border bg-white">
        {qr.data ? (
          // eslint-disable-next-line @next/next/no-img-element -- data URL, nothing to optimize
          <img src={qr.data} alt="QR Code PIX" width={280} height={280} />
        ) : (
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Gerando QR Code" />
        )}
      </div>
      <p className="text-center text-sm text-muted-foreground">Abra o app do seu banco e leia o QR Code, ou copie o código.</p>
      <textarea
        readOnly
        aria-label="PIX copia e cola"
        value={brCode}
        rows={4}
        className="w-full break-all rounded-md border bg-muted p-2 font-mono text-xs"
        onFocus={(e) => e.currentTarget.select()}
      />
      <Button type="button" className="w-full" onClick={copy}>
        <Copy className="mr-2 h-4 w-4" />
        Copiar código PIX
      </Button>
    </div>
  );
}

function ChargeBody({ c }: { c: PublicCharge }) {
  if (c.state === 'paga')
    return (
      <Notice
        icon={<CheckCircle2 className="h-12 w-12 text-green-600" />}
        title="Pagamento confirmado"
        text={c.paidAt ? `Pago em ${new Date(c.paidAt).toLocaleDateString('pt-BR')}. Obrigado!` : 'Obrigado!'}
      />
    );
  if (c.state === 'cancelada')
    return <Notice icon={<XCircle className="h-12 w-12 text-muted-foreground" />} title="Cobrança cancelada" text="Esta cobrança não está mais disponível." />;
  return (
    <div className="space-y-4">
      <div className="rounded-lg border p-4 text-center">
        {c.customerFirstName && <p className="text-sm text-muted-foreground">Olá, {c.customerFirstName}</p>}
        <p className="mt-1 text-3xl font-bold">{brl(c.amountDue)}</p>
        <p className="mt-1 text-sm">{c.description}</p>
        <p className="text-xs text-muted-foreground">Vencimento: {dateBr(c.dueDate)}</p>
        {c.fees && c.fees.total > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Inclui {brl(c.fees.total)} de multa e juros ({c.fees.daysLate} dias de atraso). Valor original: {brl(c.balance)}.
          </p>
        )}
      </div>
      {c.brCode ? <PixQr brCode={c.brCode} /> : <Notice icon={<XCircle className="h-10 w-10" />} title="PIX indisponível" text="Fale com o estabelecimento." />}
    </div>
  );
}

function Charge() {
  const token = useSearchParams().get('t');
  const q = useQuery({
    queryKey: ['pagar', token],
    queryFn: () => fetchCharge(token as string),
    enabled: !!token,
    retry: false,
    // Flip to "paga" without a manual reload once the operator confirms the payment.
    refetchInterval: (query) => (query.state.data?.state === 'ativa' ? 15_000 : false),
  });

  if (!token) return <Shell><NotFound /></Shell>;
  if (q.isLoading)
    return (
      <Shell>
        <div className="flex justify-center py-16" role="status" aria-label="Carregando">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </Shell>
    );
  if (q.data) return <Shell tenant={q.data.tenantName}><ChargeBody c={q.data} /></Shell>;

  const status = q.error instanceof HttpError ? q.error.status : 0;
  if (status === 410)
    return <Shell><Notice icon={<XCircle className="h-12 w-12 text-muted-foreground" />} title="Link expirado" text="Peça um novo link ao estabelecimento." /></Shell>;
  if (status === 429)
    return <Shell><Notice icon={<Loader2 className="h-12 w-12 text-muted-foreground" />} title="Tente em instantes" text="Muitos acessos em pouco tempo. Aguarde um minuto e recarregue." /></Shell>;
  if (status === 404) return <Shell><NotFound /></Shell>;
  return (
    <Shell>
      <Notice icon={<XCircle className="h-12 w-12 text-muted-foreground" />} title="Não foi possível carregar" text="Verifique sua conexão e tente novamente." />
      <Button type="button" variant="outline" className="mt-4 w-full" onClick={() => q.refetch()}>
        Tentar novamente
      </Button>
    </Shell>
  );
}

function NotFound() {
  return <Notice icon={<XCircle className="h-12 w-12 text-muted-foreground" />} title="Cobrança não encontrada" text="Confira o link recebido ou peça um novo ao estabelecimento." />;
}

export default function PagarPage() {
  return (
    <Suspense>
      <Charge />
    </Suspense>
  );
}
