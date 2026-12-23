'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { usePayCharge } from '@/hooks/use-charges';
import { apiErrorMessage, type PaymentMethodKey } from '@/hooks/use-service-orders';
import { formatCurrency } from '@/lib/currency';
import { paymentMethodLabel } from '@/lib/labels';
import type { ChargeView } from '@/types/cobranca';

const METHODS: PaymentMethodKey[] = ['pix', 'cash', 'credit_card', 'debit_card'];

interface Props {
  charge: ChargeView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Mount per open (conditional render): the idempotencyKey is one uuid per modal, so a double click settles once. */
export function MarkPaidDialog({ charge, open, onOpenChange }: Props) {
  const pay = usePayCharge();
  const today = format(new Date(), 'yyyy-MM-dd');
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(charge.amountDue);
  const [paidAt, setPaidAt] = useState(today);
  const [method, setMethod] = useState<PaymentMethodKey>('pix');
  const [error, setError] = useState<string | null>(null);

  // The server splits the excess over the balance into fees; it rejects anything above balance + fees.
  const invalid = !(amount > 0) || !paidAt || paidAt > today;

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    pay.mutate(
      { id: charge.id, amount, paymentMethod: method, paidAt, idempotencyKey },
      {
        onSuccess: () => onOpenChange(false),
        onError: (e) => setError(apiErrorMessage(e, 'Falha ao registrar o pagamento')),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>Marcar como pago</DialogTitle>
            <DialogDescription>
              {charge.title.description} · saldo {formatCurrency(charge.title.balance)}
              {charge.fees && charge.fees.total > 0 && ` + multa e juros ${formatCurrency(charge.fees.total)}`}
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="charge-pay-amount">Valor recebido</Label>
            <CurrencyInput id="charge-pay-amount" value={amount} onValueChange={setAmount} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="charge-pay-date">Data</Label>
              <Input id="charge-pay-date" type="date" max={today} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
            </div>
            <div>
              <Label>Forma de pagamento</Label>
              <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethodKey)}>
                <SelectTrigger aria-label="Forma de pagamento"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {METHODS.map((m) => <SelectItem key={m} value={m}>{paymentMethodLabel(m)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Voltar</Button>
            <Button type="submit" disabled={invalid || pay.isPending}>
              {pay.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar pagamento
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
