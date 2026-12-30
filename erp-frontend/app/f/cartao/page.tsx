'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { Gift } from 'lucide-react';
import { GoogleWalletButton, HttpError, LoadFailed, Notice, publicFetch, PublicShell, Spinner, StampGrid } from '@/components/loyalty/public';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { isStampCard, textOn } from '@/lib/loyalty';
import type { PublicCardResponse, SelfRedeemResponse } from '@/types/loyalty';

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

/**
 * v1.3 self-redeem receipt, shown to the attendant: big, animated, with a running clock so a screenshot
 * of an old receipt is easy to tell apart.
 */
function Receipt({ r, color }: { r: SelfRedeemResponse; color: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const at = new Date(r.redeemedAt);
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 p-6 text-center" style={{ backgroundColor: color, color: textOn(color) }} role="alert">
      <Gift className="h-24 w-24 animate-bounce" aria-hidden="true" />
      <p className="animate-pulse text-5xl font-black tracking-wide">RESGATADO</p>
      <p className="text-3xl font-bold break-words">{r.reward}</p>
      <p className="text-2xl font-semibold">
        {at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}, {at.toLocaleDateString('pt-BR')}
      </p>
      <p className="font-mono text-lg tabular-nums opacity-80" aria-label="Hora atual">
        agora: {now.toLocaleTimeString('pt-BR')}
      </p>
      <p className="text-sm opacity-80">Mostre esta tela ao atendente.</p>
    </div>
  );
}

function CardView({
  data: { available, program, card, wallet, canManage },
  onDelete,
  deleting,
  onRedeem,
  redeeming,
}: {
  data: PublicCardResponse;
  onDelete: () => void;
  deleting: boolean;
  onRedeem: () => void;
  redeeming: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [confirmRedeem, setConfirmRedeem] = useState(false);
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
        {isStampCard(program) ? (
          <StampGrid program={program} points={card.points} color={color} />
        ) : (
          <>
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
          </>
        )}
        <SerialQr serial={card.serial} />
      </section>
      {canManage && available && card.points >= card.goal && (
        <Button className="h-14 w-full bg-green-600 text-lg text-white hover:bg-green-700" disabled={redeeming} onClick={() => setConfirmRedeem(true)}>
          <Gift aria-hidden="true" />
          Resgatar agora
        </Button>
      )}
      <GoogleWalletButton href={wallet.google} />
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
        {canManage ? (
          <button type="button" disabled={deleting} className="min-h-11 text-xs text-muted-foreground underline underline-offset-4" onClick={() => setConfirming(true)}>
            Excluir meus dados
          </button>
        ) : (
          <p className="text-xs text-muted-foreground">Para excluir seus dados, peça no estabelecimento.</p>
        )}
      </div>
      <ConfirmDialog
        open={confirmRedeem}
        onOpenChange={setConfirmRedeem}
        onConfirm={onRedeem}
        title="Resgatar agora?"
        description={`Faça isso na frente do atendente: ${program.rewardDescription}. Seus pontos serão usados.`}
        confirmText="Resgatar"
      />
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
  // Without the token (link from a Wallet pass or the scan page) the card comes from the httpOnly cookie.
  const base = slug ? encodeURIComponent(slug) : null;
  const path = base ? (token ? `${base}/cards/${encodeURIComponent(token)}` : `${base}/me`) : null;
  const q = useQuery({
    queryKey: ['loyalty-card-public', path],
    queryFn: () => publicFetch<PublicCardResponse>(path as string),
    enabled: !!path,
    retry: false,
  });
  const redeem = useMutation({
    mutationFn: (requestId: string) =>
      publicFetch<SelfRedeemResponse>(`${base}/me/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId }),
      }),
    onSuccess: () => q.refetch(),
    onError: (e) => {
      const code = e instanceof HttpError ? e.body.code : undefined;
      toast.error(code === 'GOAL_NOT_REACHED' ? 'Ainda faltam pontos para o prêmio.' : 'Não foi possível resgatar. Tente novamente.');
    },
  });
  const remove = useMutation({
    mutationFn: () =>
      publicFetch<{ deleted: true }>(`${base}/me`, { method: 'DELETE' }),
    // GAP: failed deletion is not in the contract.
    onError: () => toast.error('Não foi possível excluir. Tente novamente.'),
  });
  const status = q.error instanceof HttpError ? q.error.status : 0;

  const body = () => {
    if (remove.isSuccess) return <Notice title="Seus dados foram excluídos." />;
    if (!path || status === 404) return <Notice title="Cartão não encontrado" />;
    if (redeem.data && q.data) return <Receipt r={redeem.data} color={q.data.program.color} />;
    if (q.data)
      return (
        <CardView
          data={q.data}
          onDelete={() => remove.mutate()}
          deleting={remove.isPending}
          onRedeem={() => redeem.mutate(crypto.randomUUID())}
          redeeming={redeem.isPending}
        />
      );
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
