'use client';

import { useState } from 'react';
import { ChargeCard } from '@/components/cobranca/charge-card';
import { PageLoading } from '@/components/ui/loading-spinner';
import { SettleDialog } from '@/components/financeiro/settle-dialog';
import { TitleFormDialog } from '@/components/financeiro/title-form-dialog';
import { TitleStatusBadge } from '@/components/financeiro/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ErrorState } from '@/components/ui/states';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useCancelTitle, useReversePayment, useTitle } from '@/hooks/use-finance';
import { formatCurrency } from '@/lib/currency';
import { formatDateOnly, paymentMethodLabel, titleOriginLabel } from '@/lib/labels';

export function TitleDetailSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data: title, isLoading, isError, refetch } = useTitle(id);
  const reverse = useReversePayment();
  const cancel = useCancelTitle();
  const [settling, setSettling] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [reversing, setReversing] = useState<string | null>(null);

  const open = !!title && (title.status === 'aberto' || title.status === 'parcial');
  const party = title?.customerName ?? title?.counterpartyName ?? '-';

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{title?.description ?? 'Título'}</SheetTitle>
          <SheetDescription>{title ? `${title.categoryName} · ${party}` : 'Detalhes do título'}</SheetDescription>
        </SheetHeader>
        {isLoading ? (
          <PageLoading />
        ) : isError || !title ? (
          <ErrorState title="Erro" message="Falha ao carregar o título" retry={() => refetch()} />
        ) : (
          <div className="space-y-6 px-4 pb-6">
            <div className="flex items-center gap-2">
              <TitleStatusBadge title={title} />
              <Badge variant="outline">{titleOriginLabel(title.origin)}</Badge>
              {title.installmentCount && (
                <Badge variant="outline">Parcela {title.installmentNumber}/{title.installmentCount}</Badge>
              )}
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-muted-foreground">Vencimento</dt><dd className="font-medium">{formatDateOnly(title.dueDate)}</dd></div>
              <div><dt className="text-muted-foreground">Valor</dt><dd className="font-medium">{formatCurrency(title.amount)}</dd></div>
              <div><dt className="text-muted-foreground">Pago</dt><dd className="font-medium">{formatCurrency(title.paidAmount)}</dd></div>
              <div><dt className="text-muted-foreground">Saldo</dt><dd className="font-medium">{formatCurrency(title.balance)}</dd></div>
              {title.notes && <div className="col-span-2"><dt className="text-muted-foreground">Observações</dt><dd>{title.notes}</dd></div>}
            </dl>

            <div className="flex flex-wrap gap-2">
              {open && <Button onClick={() => setSettling(true)}>{title.type === 'receber' ? 'Receber' : 'Pagar'}</Button>}
              {open && <Button variant="outline" onClick={() => setEditing(true)}>Editar</Button>}
              {open && title.paidAmount === 0 && (
                <Button variant="outline" onClick={() => setConfirmCancel(true)}>Cancelar título</Button>
              )}
            </div>

            {open && title.type === 'receber' && <ChargeCard titleId={title.id} />}

            <section>
              <h3 className="mb-2 font-semibold">Baixas</h3>
              {title.payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma baixa registrada.</p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {title.payments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 p-3 text-sm">
                      <div className={p.reversedAt ? 'text-muted-foreground line-through' : ''}>
                        <p className="font-medium">{formatCurrency(p.amount)} · {paymentMethodLabel(p.paymentMethod)}</p>
                        <p>{formatDateOnly(p.paidAt)}{p.source === 'cobranca' ? ' · Cobrança' : ''}</p>
                      </div>
                      {p.reversedAt ? (
                        <Badge variant="secondary">Estornada</Badge>
                      ) : (
                        <Button size="sm" variant="outline" disabled={reverse.isPending} onClick={() => setReversing(p.id)}>
                          Estornar
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {settling && <SettleDialog key={`s-${title.paidAmount}`} title={title} open onOpenChange={setSettling} />}
            {editing && <TitleFormDialog key={title.updatedAt} type={title.type} title={title} open onOpenChange={setEditing} />}
            <ConfirmDialog
              open={confirmCancel}
              onOpenChange={setConfirmCancel}
              title="Cancelar título?"
              description="O título será cancelado e deixa de contar nos saldos."
              confirmText="Cancelar título"
              cancelText="Voltar"
              variant="destructive"
              onConfirm={() => cancel.mutate(title.id)}
            />
            <ConfirmDialog
              open={!!reversing}
              onOpenChange={(o) => !o && setReversing(null)}
              title="Estornar baixa?"
              description="A baixa será revertida e o saldo do título volta a ficar em aberto. Se foi lançada no caixa, o lançamento é removido."
              confirmText="Estornar"
              cancelText="Voltar"
              variant="destructive"
              onConfirm={() => reversing && reverse.mutate({ titleId: title.id, paymentId: reversing })}
            />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
