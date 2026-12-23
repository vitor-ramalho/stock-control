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
import { useCurrentCashRegister } from '@/hooks/use-cash-register';
import { useSettleTitle, type FinanceTitle } from '@/hooks/use-finance';
import { apiErrorMessage, type PaymentMethodKey } from '@/hooks/use-service-orders';
import { newIdempotencyKey } from '@/lib/idempotency';
import { formatCurrency } from '@/lib/currency';
import { paymentMethodLabel } from '@/lib/labels';

const METHODS: PaymentMethodKey[] = ['cash', 'credit_card', 'debit_card', 'pix'];

interface Props {
  title: FinanceTitle;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Mount per title (key={title.id}) so the form starts from the current balance. */
export function SettleDialog({ title, open, onOpenChange }: Props) {
  const settle = useSettleTitle(title.id);
  const { data: register } = useCurrentCashRegister();
  const today = format(new Date(), 'yyyy-MM-dd');
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [amount, setAmount] = useState(title.balance);
  const [paidAt, setPaidAt] = useState(today);
  const [method, setMethod] = useState<PaymentMethodKey>('pix');
  const [registerCash, setRegisterCash] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const receber = title.type === 'receber';
  const showCashOption = method === 'cash' && !!register;
  const invalid = !(amount > 0) || amount > title.balance + 0.001 || !paidAt || paidAt > today;

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    settle.mutate(
      { idempotencyKey, amount, paidAt, paymentMethod: method, registerCash: showCashOption ? registerCash : false },
      {
        onSuccess: () => onOpenChange(false),
        onError: (e) => setError(apiErrorMessage(e, 'Falha ao registrar a baixa')),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{receber ? 'Receber' : 'Pagar'}: {title.description}</DialogTitle>
            <DialogDescription>
              Saldo em aberto {formatCurrency(title.balance)} de {formatCurrency(title.amount)}.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="settle-amount">Valor</Label>
            <CurrencyInput id="settle-amount" value={amount} onValueChange={setAmount} />
            {amount > title.balance + 0.001 && (
              <p className="text-sm text-destructive mt-1">Valor maior que o saldo em aberto</p>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="settle-date">Data</Label>
              <Input id="settle-date" type="date" max={today} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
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
          {showCashOption && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={registerCash} onChange={(e) => setRegisterCash(e.target.checked)} />
              Lançar no caixa aberto
            </label>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Voltar</Button>
            <Button type="submit" disabled={invalid || settle.isPending}>
              {settle.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar baixa
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
