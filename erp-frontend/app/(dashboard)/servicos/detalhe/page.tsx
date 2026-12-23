'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { addDays, format } from 'date-fns';
import { ArrowLeft } from 'lucide-react';
import { withAuth } from '@/components/auth/with-auth';
import { withModule } from '@/components/module-gate';
import { OrderOriginBadge, OrderStatusBadge } from '@/components/servicos/order-badges';
import { NfsePanel } from '@/components/servicos/nfse-panel';
import { OrderForm } from '@/components/servicos/order-form';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageLoading } from '@/components/ui/loading-spinner';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCurrentCashRegister } from '@/hooks/use-cash-register';
import { useModules } from '@/hooks/use-modules';
import { usePermissions } from '@/hooks/use-permissions';
import {
  apiErrorMessage,
  useServiceOrder,
  useServiceOrderAction,
  useUpdateServiceOrder,
  type PaymentMethodKey,
  type ServiceOrderAction,
} from '@/hooks/use-service-orders';
import { formatCurrency } from '@/lib/currency';
import { formatDateTime, paymentMethodLabel, serviceOrderNumber } from '@/lib/labels';

const PAYMENT_METHODS: PaymentMethodKey[] = ['cash', 'credit_card', 'debit_card', 'pix'];

function OrderDetail({ id }: { id: string }) {
  const { canManageServiceOrders } = usePermissions();
  const { data: order, isLoading, isError, refetch } = useServiceOrder(id);
  const { data: cash } = useCurrentCashRegister();
  const act = useServiceOrderAction(id);
  const update = useUpdateServiceOrder(id);
  const [editing, setEditing] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [billing, setBilling] = useState(false);
  const { isEnabled } = useModules();
  const financeiro = isEnabled('financeiro');
  const [method, setMethod] = useState<PaymentMethodKey>('cash');
  const [terms, setTerms] = useState<'vista' | 'prazo'>('vista');
  const [dueDate, setDueDate] = useState(() => format(addDays(new Date(), 30), 'yyyy-MM-dd'));
  const [actionError, setActionError] = useState<string | null>(null);

  if (isLoading) return <PageLoading />;
  if (isError || !order) {
    return <ErrorState title="Erro" message="Falha ao carregar a ordem de serviço" retry={() => refetch()} />;
  }

  const run = (action: ServiceOrderAction, paymentMethod?: PaymentMethodKey, due?: string) => {
    setActionError(null);
    act.mutate(
      { action, paymentMethod, dueDate: due },
      { onError: (e) => setActionError(apiErrorMessage(e, 'Falha ao executar a ação')) },
    );
  };

  if (editing) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Editar {serviceOrderNumber(order.number)}</h1>
        <OrderForm
          initial={order}
          saving={update.isPending}
          onCancel={() => setEditing(false)}
          onSubmit={(data) => update.mutate(data, { onSuccess: () => setEditing(false) })}
        />
      </div>
    );
  }

  const { status } = order;
  const busy = act.isPending;
  const prazo = financeiro && terms === 'prazo';
  const timeline = [
    { label: 'Criada', at: order.createdAt },
    { label: 'Concluída', at: order.concludedAt },
    { label: 'Faturada', at: order.billedAt },
    { label: 'Cancelada', at: order.cancelledAt },
  ].filter((t) => t.at);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/servicos"><ArrowLeft className="mr-2 h-4 w-4" />Voltar</Link>
          </Button>
          <h1 className="text-3xl font-bold">{serviceOrderNumber(order.number)}</h1>
          <div className="flex gap-2">
            <OrderStatusBadge status={status} />
            <OrderOriginBadge origin={order.origin} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {status === 'aberta' && (
            <Button disabled={busy} onClick={() => run('start')}>Iniciar</Button>
          )}
          {status === 'aberta' && canManageServiceOrders && (
            <Button variant="outline" disabled={busy} onClick={() => setEditing(true)}>Editar</Button>
          )}
          {status === 'em_andamento' && (
            <Button disabled={busy} onClick={() => run('conclude')}>Concluir</Button>
          )}
          {status === 'concluida' && canManageServiceOrders && (
            <Button disabled={busy} onClick={() => setBilling(true)}>Faturar</Button>
          )}
          {(status === 'aberta' || status === 'em_andamento' || status === 'concluida') && canManageServiceOrders && (
            <Button variant="destructive" disabled={busy} onClick={() => setConfirmCancel(true)}>Cancelar</Button>
          )}
        </div>
      </div>

      {actionError && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>Não foi possível concluir a ação</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Cliente</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-medium">{order.customer?.name ?? '-'}</p>
            {order.customer?.document && <p>{order.customer.document}</p>}
            {order.customer?.phone && <p>{order.customer.phone}</p>}
            {order.customer?.email && <p>{order.customer.email}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Linha do tempo</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {timeline.map((t) => (
              <p key={t.label}><span className="text-muted-foreground">{t.label}:</span> {formatDateTime(t.at as string)}</p>
            ))}
            {order.scheduledAt && <p><span className="text-muted-foreground">Agendada para:</span> {formatDateTime(order.scheduledAt)}</p>}
            {order.professionalName && <p><span className="text-muted-foreground">Profissional:</span> {order.professionalName}</p>}
            {order.paymentMethod && <p><span className="text-muted-foreground">Pagamento:</span> {paymentMethodLabel(order.paymentMethod)}</p>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Itens</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Descrição</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead className="text-right">Qtd</TableHead>
                <TableHead className="text-right">Valor unit.</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {order.items?.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>{i.description}</TableCell>
                  <TableCell>{i.type === 'part' ? 'Peça' : 'Serviço'}</TableCell>
                  <TableCell className="text-right">{i.quantity}</TableCell>
                  <TableCell className="text-right">{formatCurrency(i.unitPrice)}</TableCell>
                  <TableCell className="text-right">{formatCurrency(i.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <dl className="mt-4 ml-auto w-64 space-y-1 text-sm">
            <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatCurrency(order.subtotal)}</dd></div>
            <div className="flex justify-between"><dt>Desconto</dt><dd>- {formatCurrency(order.discount)}</dd></div>
            <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd>{formatCurrency(order.total)}</dd></div>
          </dl>
          {order.notes && <p className="mt-4 text-sm"><span className="text-muted-foreground">Observações:</span> {order.notes}</p>}
        </CardContent>
      </Card>

      {status === 'faturada' && <NfsePanel orderId={order.id} />}

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={`Cancelar ${serviceOrderNumber(order.number)}?`}
        description={
          status === 'concluida'
            ? 'A ordem será cancelada e o estoque das peças será devolvido. Esta ação não pode ser desfeita.'
            : 'A ordem será cancelada. Esta ação não pode ser desfeita.'
        }
        confirmText="Cancelar OS"
        cancelText="Voltar"
        variant="destructive"
        onConfirm={() => run('cancel')}
      />

      <Dialog open={billing} onOpenChange={setBilling}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Faturar {serviceOrderNumber(order.number)}</DialogTitle>
            <DialogDescription>
              Total {formatCurrency(order.total)}.{' '}
              {prazo
                ? 'O valor entra em Contas a receber e não movimenta o caixa agora.'
                : cash ? 'O valor será lançado no caixa aberto.' : 'Não há caixa aberto: nenhum lançamento financeiro será criado.'}
            </DialogDescription>
          </DialogHeader>
          {financeiro && (
            <div className="space-y-2">
              <Label>Pagamento</Label>
              <RadioGroup value={terms} onValueChange={(v) => setTerms(v as 'vista' | 'prazo')} className="flex gap-6">
                <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="vista" aria-label="À vista" />À vista</label>
                <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="prazo" aria-label="A prazo" />A prazo</label>
              </RadioGroup>
            </div>
          )}
          {prazo && (
            <div className="space-y-2">
              <Label htmlFor="bill-due">Vencimento</Label>
              <Input id="bill-due" type="date" min={format(new Date(), 'yyyy-MM-dd')} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          )}
          {!prazo && <div className="space-y-2">
            <Label>Forma de pagamento</Label>
            <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethodKey)}>
              <SelectTrigger aria-label="Forma de pagamento"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>{paymentMethodLabel(m)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setBilling(false)}>Voltar</Button>
            <Button
              disabled={busy || (prazo && !dueDate)}
              onClick={() => {
                setBilling(false);
                if (prazo) run('bill', undefined, dueDate);
                else run('bill', method);
              }}
            >
              Confirmar faturamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DetailRoute() {
  const id = useSearchParams().get('id');
  const router = useRouter();
  if (!id) return <ErrorState title="Erro" message="Ordem de serviço não informada" retry={() => router.push('/servicos')} />;
  return <OrderDetail key={id} id={id} />;
}

function DetalhePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <DetailRoute />
    </Suspense>
  );
}

export default withAuth(withModule(DetalhePage, 'servicos'));
