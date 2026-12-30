'use client';

import { Suspense, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { HttpError, LoadFailed, Notice, publicFetch, PublicShell, Spinner } from '@/components/loyalty/public';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { textOn } from '@/lib/loyalty';
import type { PublicCardResponse } from '@/types/loyalty';

const noop = () => () => {};

function WalletButtons({ wallet }: { wallet: PublicCardResponse['wallet'] }) {
  const android = useSyncExternalStore(noop, () => /android/i.test(navigator.userAgent), () => false);
  const links = [
    { href: wallet.apple, label: 'Adicionar à Apple Wallet' },
    { href: wallet.google, label: 'Adicionar ao Google Wallet' },
  ];
  if (android) links.reverse();
  const available = links.filter((l): l is { href: string; label: string } => !!l.href);
  if (!available.length) return <p className="text-center text-sm text-muted-foreground">Guarde este link: ele é o seu cartão.</p>;
  return (
    <div className="space-y-2">
      {available.map((l) => (
        <Button key={l.label} asChild className="h-12 w-full">
          <a href={l.href}>{l.label}</a>
        </Button>
      ))}
    </div>
  );
}

function SerialQr({ serial }: { serial: string }) {
  const qr = useQuery({
    queryKey: ['loyalty-serial-qr', serial],
    queryFn: () => QRCode.toDataURL(serial, { margin: 1, width: 200 }),
    staleTime: Infinity,
  });
  return (
    <div className="mx-auto flex h-52 w-52 items-center justify-center rounded-lg bg-white">
      {qr.data && (
        // eslint-disable-next-line @next/next/no-img-element -- data URL, nothing to optimize
        <img src={qr.data} alt="QR do seu cartão" width={200} height={200} />
      )}
    </div>
  );
}

function CardView({ data: { available, program, card, wallet }, onDelete, deleting }: { data: PublicCardResponse; onDelete: () => void; deleting: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const color = available ? program.color : '#6b7280';
  const fg = textOn(color);

  return (
    <div className="space-y-4">
      {!available && <p role="status" className="text-center font-medium">Programa pausado: seus pontos estão guardados</p>}
      <section className="space-y-4 rounded-xl p-6 text-center shadow" style={{ backgroundColor: color, color: fg }}>
        {program.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- tenant-hosted URL, static export
          <img src={program.logoUrl} alt="" referrerPolicy="no-referrer" className={`mx-auto h-20 w-20 rounded-full bg-white object-contain ${available ? '' : 'grayscale'}`} />
        )}
        <div>
          <h1 className="text-2xl font-bold break-words">{program.name}</h1>
          <p>{card.firstName}</p>
        </div>
        <p className="text-lg font-semibold">{card.progressText}</p>
        <div
          role="progressbar"
          aria-label="Progresso até o prêmio"
          aria-valuemin={0}
          aria-valuemax={card.goal}
          aria-valuenow={Math.min(card.points, card.goal)}
          className="h-3 overflow-hidden rounded-full border"
          style={{ borderColor: fg }}
        >
          <div className="h-full" style={{ width: `${Math.min(100, (card.points / card.goal) * 100)}%`, backgroundColor: fg }} />
        </div>
        <SerialQr serial={card.serial} />
      </section>
      <WalletButtons wallet={wallet} />
      {(program.termsText || program.contactText) && (
        <section className="space-y-3 rounded-lg border p-4 text-sm">
          {program.termsText && (
            <div>
              <h2 className="font-semibold">Regras</h2>
              <p className="whitespace-pre-line break-words">{program.termsText}</p>
            </div>
          )}
          {program.contactText && (
            <div>
              <h2 className="font-semibold">Contato</h2>
              <p className="whitespace-pre-line break-words">{program.contactText}</p>
            </div>
          )}
        </section>
      )}
      <div className="text-center">
        <button type="button" disabled={deleting} className="min-h-11 text-xs text-muted-foreground underline underline-offset-4" onClick={() => setConfirming(true)}>
          Excluir meus dados
        </button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        onConfirm={onDelete}
        title="Excluir meus dados?"
        description="Seu cartão e seus pontos serão removidos. Essa ação não pode ser desfeita."
        confirmText="Excluir"
        variant="destructive"
      />
    </div>
  );
}

function WebCard() {
  const params = useSearchParams();
  const slug = params.get('e');
  const token = params.get('t');
  const path = slug && token ? `${encodeURIComponent(slug)}/cards/${encodeURIComponent(token)}` : null;
  const q = useQuery({
    queryKey: ['loyalty-card-public', path],
    queryFn: () => publicFetch<PublicCardResponse>(path as string),
    enabled: !!path,
    retry: false,
  });
  const remove = useMutation({
    mutationFn: () => publicFetch<{ deleted: true }>(path as string, { method: 'DELETE' }),
    // GAP: failed deletion is not in the contract.
    onError: () => toast.error('Não foi possível excluir. Tente novamente.'),
  });
  const status = q.error instanceof HttpError ? q.error.status : 0;

  const body = () => {
    if (remove.isSuccess) return <Notice title="Seus dados foram excluídos." />;
    if (!path || status === 404) return <Notice title="Cartão não encontrado" />;
    if (q.data) return <CardView data={q.data} onDelete={() => remove.mutate()} deleting={remove.isPending} />;
    if (q.isError) return <LoadFailed error={q.error} retry={() => q.refetch()} />;
    return <Spinner />;
  };

  return <PublicShell>{body()}</PublicShell>;
}

export default function WebCardPage() {
  return (
    <Suspense>
      <WebCard />
    </Suspense>
  );
}
