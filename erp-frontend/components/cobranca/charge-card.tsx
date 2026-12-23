'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Copy, Loader2, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { ChargeStateBadge } from '@/components/cobranca/charge-state-badge';
import { MarkPaidDialog } from '@/components/cobranca/mark-paid-dialog';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useCancelCharge, useChargeByTitle, useCreateCharge, useRegenerateCharge } from '@/hooks/use-charges';
import { useModules } from '@/hooks/use-modules';
import { formatCurrency } from '@/lib/currency';
import { formatDateOnly } from '@/lib/labels';
import type { ChargeView } from '@/types/cobranca';

function copy(text: string, ok: string) {
  navigator.clipboard.writeText(text).then(() => toast.success(ok), () => toast.error('Não foi possível copiar'));
}

function Qr({ brCode }: { brCode: string }) {
  const qr = useQuery({
    queryKey: ['charge-qr', brCode],
    queryFn: () => QRCode.toDataURL(brCode, { margin: 1, width: 200, errorCorrectionLevel: 'M' }),
    staleTime: Infinity,
  });
  return qr.data ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={qr.data} alt="QR Code PIX" width={200} height={200} className="rounded border" />
  ) : (
    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Gerando QR Code" />
  );
}

function ChargeBody({ charge }: { charge: ChargeView }) {
  const regenerate = useRegenerateCharge();
  const cancel = useCancelCharge();
  const [paying, setPaying] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const active = charge.state === 'ativa';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <ChargeStateBadge state={charge.state} />
        <span className="text-sm text-muted-foreground">
          {charge.state === 'paga' && charge.paidAt ? `Pago em ${formatDateOnly(charge.paidAt)}` : `Expira em ${formatDateOnly(charge.expiresAt)}`}
        </span>
      </div>
      {active && (
        <>
          <p className="text-sm">
            Valor a cobrar <strong>{formatCurrency(charge.amountDue)}</strong>
            {charge.fees && charge.fees.total > 0 && (
              <span className="text-muted-foreground"> (inclui multa e juros de {formatCurrency(charge.fees.total)})</span>
            )}
          </p>
          {charge.brCode && <div className="flex justify-center"><Qr brCode={charge.brCode} /></div>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => copy(charge.link, 'Link copiado')}>
              <Copy className="mr-1 h-4 w-4" /> Copiar link
            </Button>
            {charge.brCode && (
              <Button size="sm" variant="outline" onClick={() => copy(charge.brCode as string, 'Código PIX copiado')}>
                <Copy className="mr-1 h-4 w-4" /> Copiar PIX
              </Button>
            )}
            {charge.waUrl ? (
              <Button size="sm" variant="outline" asChild>
                <a href={charge.waUrl} target="_blank" rel="noopener noreferrer"><MessageCircle className="mr-1 h-4 w-4" /> WhatsApp</a>
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled title="Cliente sem telefone">
                <MessageCircle className="mr-1 h-4 w-4" /> WhatsApp
              </Button>
            )}
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {active && <Button size="sm" onClick={() => setPaying(true)}>Marcar pago</Button>}
        {charge.state !== 'paga' && (
          <Button size="sm" variant="outline" disabled={regenerate.isPending} onClick={() => regenerate.mutate(charge.id)}>
            Regenerar link
          </Button>
        )}
        {active && (
          <Button size="sm" variant="outline" onClick={() => setConfirmCancel(true)}>Cancelar cobrança</Button>
        )}
      </div>
      {paying && <MarkPaidDialog charge={charge} open onOpenChange={setPaying} />}
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancelar cobrança?"
        description="O link deixa de funcionar. O título continua em aberto."
        confirmText="Cancelar cobrança"
        cancelText="Voltar"
        variant="destructive"
        onConfirm={() => cancel.mutate(charge.id)}
      />
    </div>
  );
}

/** Cobrança card for an open receivable; renders nothing unless the cobranca module is enabled. */
export function ChargeCard({ titleId }: { titleId: string }) {
  const { isEnabled } = useModules();
  const enabled = isEnabled('cobranca');
  const { data: charge, isLoading, isError } = useChargeByTitle(enabled ? titleId : null);
  const create = useCreateCharge();
  if (!enabled) return null;

  return (
    <section>
      <h3 className="mb-2 font-semibold">Cobrança</h3>
      {isLoading ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Carregando cobrança" />
      ) : isError ? (
        <p className="text-sm text-destructive">Falha ao carregar a cobrança.</p>
      ) : charge ? (
        <ChargeBody charge={charge} />
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Gere um link e QR Code PIX para o cliente pagar.</p>
          <Button size="sm" disabled={create.isPending} onClick={() => create.mutate(titleId)}>
            {create.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Gerar cobrança
          </Button>
        </div>
      )}
    </section>
  );
}
