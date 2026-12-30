'use client';

import { useEffect, useState } from 'react';
import { Gift, SlidersHorizontal, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { AdjustDialog } from '@/components/loyalty/adjust-dialog';
import { ModuleOff } from '@/components/loyalty/module-off';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Label } from '@/components/ui/label';
import { isModuleDisabled, useCanUndo, useCardAction, useDeleteCard, useSessionCredits } from '@/hooks/use-loyalty';
import { usePermissions } from '@/hooks/use-permissions';
import { newIdempotencyKey } from '@/lib/idempotency';
import { creditPreview, maskPhone, pointsLabel, progressText } from '@/lib/loyalty';
import { cn } from '@/lib/utils';
import type { LoyaltyCard, ProgramInput } from '@/types/loyalty';

export function CardPanel({ card, program, onDeleted }: { card: LoyaltyCard; program: ProgramInput; onDeleted: () => void }) {
  const { canManageProducts: isManager } = usePermissions();
  const action = useCardAction(card.id);
  const remove = useDeleteCard();
  const { mark, clear } = useSessionCredits.getState();
  const canUndo = useCanUndo(card.id);
  const [amount, setAmount] = useState(0);
  const [flash, setFlash] = useState(false);
  const [dialog, setDialog] = useState<'redeem' | 'adjust' | 'delete' | null>(null);
  const close = () => setDialog(null);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(false), 1200);
    return () => clearTimeout(timer);
  }, [flash]);

  if (isModuleDisabled(action.error)) return <ModuleOff />;

  const byAmount = program.ruleType === 'per_amount';
  const amountCents = Math.round(amount * 100);
  const gain = creditPreview(program, amountCents);

  const credit = () =>
    action.mutate(
      { type: 'credit', requestId: newIdempotencyKey(), amountCents: byAmount ? amountCents : undefined },
      {
        onSuccess: (r) => {
          setAmount(0);
          if (r.status === 'duplicate') return void toast('Crédito já registrado');
          mark(card.id);
          setFlash(true);
          toast.success(`+${pointsLabel(gain)} para ${card.customerName?.split(' ')[0]}`);
        },
      },
    );

  return (
    <Card className={cn('transition-shadow', flash && 'ring-4 ring-green-500')}>
      <CardContent className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold break-words">{card.customerName}</h2>
          <p className="text-sm text-muted-foreground">{maskPhone(card.phoneE164)}</p>
        </div>
        <div className="space-y-2" aria-live="polite">
          <p className="text-5xl font-bold">{card.points}</p>
          <div
            role="progressbar"
            aria-label="Progresso até o prêmio"
            aria-valuemin={0}
            aria-valuemax={program.goal}
            aria-valuenow={Math.min(card.points, program.goal)}
            className="h-3 overflow-hidden rounded-full bg-muted"
          >
            <div className="h-full bg-primary transition-all" style={{ width: `${Math.min(100, (card.points / program.goal) * 100)}%` }} />
          </div>
          <p className="text-sm">{progressText(card.points, program.goal)}</p>
        </div>

        {byAmount && (
          <div className="space-y-2">
            <Label htmlFor="credit-amount">Valor da compra</Label>
            <CurrencyInput id="credit-amount" className="h-11" value={amount} onValueChange={setAmount} />
          </div>
        )}
        <Button className="h-14 w-full text-lg" disabled={action.isPending || (byAmount && amountCents <= 0)} onClick={credit}>
          Creditar +{gain}
        </Button>
        {card.points >= program.goal && (
          <Button className="h-12 w-full bg-green-600 text-white hover:bg-green-700" disabled={action.isPending} onClick={() => setDialog('redeem')}>
            <Gift aria-hidden="true" />
            Resgatar prêmio
          </Button>
        )}
        {canUndo && (
          <Button
            variant="ghost"
            className="h-11 w-full"
            disabled={action.isPending}
            onClick={() =>
              action.mutate(
                { type: 'undo' },
                {
                  onSuccess: () => {
                    clear(card.id);
                    toast.success('Crédito desfeito');
                  },
                  onError: () => clear(card.id),
                },
              )
            }
          >
            <Undo2 aria-hidden="true" />
            Desfazer último crédito
          </Button>
        )}
        {isManager && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Button variant="outline" className="h-11 flex-1" onClick={() => setDialog('adjust')}>
              <SlidersHorizontal aria-hidden="true" />
              Ajustar
            </Button>
            <Button variant="ghost" className="h-11 flex-1 text-destructive" disabled={remove.isPending} onClick={() => setDialog('delete')}>
              <Trash2 aria-hidden="true" />
              Excluir dados (LGPD)
            </Button>
          </div>
        )}
      </CardContent>

      <ConfirmDialog
        open={dialog === 'redeem'}
        onOpenChange={close}
        title={`Entregar: ${program.rewardDescription}?`}
        description="O resgate fica registrado no histórico."
        confirmText="Entregar"
        onConfirm={() =>
          action.mutate(
            { type: 'redeem', requestId: newIdempotencyKey() },
            { onSuccess: () => toast.success('Prêmio entregue') },
          )
        }
      />
      <AdjustDialog cardId={card.id} open={dialog === 'adjust'} onOpenChange={close} />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={close}
        title="Excluir os dados deste cliente?"
        description="Nome, celular e cartão serão removidos. Essa ação não pode ser desfeita."
        confirmText="Excluir"
        variant="destructive"
        // mutateAsync: must leave the card even if the panel unmounts first. Errors toast in the hook.
        onConfirm={() => void remove.mutateAsync(card.id).then(onDeleted, () => {})}
      />
    </Card>
  );
}
