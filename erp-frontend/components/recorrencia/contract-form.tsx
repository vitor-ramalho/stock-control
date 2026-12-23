'use client';

import { useRef, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { CustomerPicker } from '@/components/customer-picker';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useModules } from '@/hooks/use-modules';
import { contractMonthly, type ContractInput, type RecurringContract } from '@/hooks/use-recurrence';
import type { PaymentMethodKey } from '@/hooks/use-service-orders';
import { formatCurrency } from '@/lib/currency';
import { paymentMethodLabel } from '@/lib/labels';
import type { Customer } from '@/types';

const NO_METHOD = '__prazo__'; // Radix Select forbids an empty item value
const PAYMENT_METHODS: PaymentMethodKey[] = ['cash', 'credit_card', 'debit_card', 'pix'];

interface Line {
  key: number;
  description: string;
  quantity: number;
  unitPrice: number;
}

interface Props {
  initial?: RecurringContract;
  saving: boolean;
  onSubmit: (data: ContractInput) => void;
  onCancel: () => void;
}

export function ContractForm({ initial, saving, onSubmit, onCancel }: Props) {
  const { isEnabled } = useModules();
  const nfseEnabled = isEnabled('nfse');
  const financeiro = isEnabled('financeiro');
  const editing = !!initial;
  const [customer, setCustomer] = useState<Customer | undefined>(initial?.customer);
  const [description, setDescription] = useState(initial?.description ?? '');
  const nextKey = useRef(initial?.items.length ?? 1);
  const [lines, setLines] = useState<Line[]>(
    initial?.items.map((i, idx) => ({ key: idx, ...i })) ?? [{ key: 0, description: '', quantity: 1, unitPrice: 0 }],
  );
  const [billingDay, setBillingDay] = useState(initial?.billingDay ?? 1);
  const [startDate, setStartDate] = useState(initial?.startDate.slice(0, 10) ?? '');
  const [endDate, setEndDate] = useState(initial?.endDate?.slice(0, 10) ?? '');
  const [autoBill, setAutoBill] = useState(initial?.autoBill ?? false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodKey | ''>(initial?.paymentMethod ?? '');
  const [dueDays, setDueDays] = useState(initial?.dueDays ?? 5);
  const [autoNfse, setAutoNfse] = useState(nfseEnabled && (initial?.autoNfse ?? false));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const monthly = contractMonthly(lines);
  const patch = (key: number, p: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const validate = () => {
    const e: Record<string, string> = {};
    if (!customer) e.customer = 'Selecione o cliente';
    if (!description.trim()) e.description = 'Informe a descrição';
    if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 28) e.billingDay = 'Dia deve estar entre 1 e 28';
    if (!startDate) e.startDate = 'Informe a data de início';
    if (financeiro && (!Number.isInteger(dueDays) || dueDays < 0 || dueDays > 90)) e.dueDays = 'Prazo deve estar entre 0 e 90 dias';
    if (endDate && startDate && endDate < startDate) e.endDate = 'Término não pode ser anterior ao início';
    if (autoBill && !paymentMethod && !financeiro) e.paymentMethod = 'Informe a forma de pagamento';
    lines.forEach((l) => {
      if (!l.description.trim()) e[`desc-${l.key}`] = 'Informe a descrição';
      if (!(l.quantity > 0)) e[`qty-${l.key}`] = 'Quantidade deve ser maior que zero';
    });
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!validate() || !customer) return;
    onSubmit({
      customerId: customer.id,
      description: description.trim(),
      items: lines.map((l) => ({ description: l.description.trim(), quantity: l.quantity, unitPrice: l.unitPrice })),
      billingDay,
      startDate,
      endDate: endDate || undefined,
      autoBill,
      paymentMethod: autoBill && paymentMethod ? paymentMethod : undefined,
      autoNfse: nfseEnabled && autoNfse,
      dueDays: financeiro ? dueDays : undefined,
    });
  };

  const err = (k: string) => errors[k] && <p className="text-sm text-destructive mt-1">{errors[k]}</p>;

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <Card>
        <CardHeader><CardTitle>Cliente</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <CustomerPicker customer={customer} onChange={setCustomer} error={errors.customer} readOnly={editing} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Itens mensais</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label htmlFor="description">Descrição do contrato</Label>
            <Input id="description" maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} />
            {err('description')}
          </div>
          {lines.map((l, idx) => (
            <div key={l.key} className="grid gap-3 rounded-md border p-3 md:grid-cols-12">
              <div className="md:col-span-5">
                <Label>Serviço</Label>
                <Input
                  aria-label={`Descrição da linha ${idx + 1}`}
                  value={l.description}
                  maxLength={255}
                  onChange={(e) => patch(l.key, { description: e.target.value })}
                />
                {err(`desc-${l.key}`)}
              </div>
              <div className="md:col-span-2">
                <Label>Qtd</Label>
                <Input
                  type="number"
                  min={0.001}
                  step={0.001}
                  aria-label={`Quantidade da linha ${idx + 1}`}
                  value={l.quantity}
                  onChange={(e) => patch(l.key, { quantity: Number(e.target.value) })}
                />
                {err(`qty-${l.key}`)}
              </div>
              <div className="md:col-span-2">
                <Label>Valor unit.</Label>
                <CurrencyInput
                  aria-label={`Valor unitário da linha ${idx + 1}`}
                  value={l.unitPrice}
                  onValueChange={(v) => patch(l.key, { unitPrice: v })}
                />
              </div>
              <div className="md:col-span-2">
                <Label>Total</Label>
                <p className="pt-2 font-medium">{formatCurrency(contractMonthly([l]))}</p>
              </div>
              <div className="flex items-end md:col-span-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remover linha ${idx + 1}`}
                  disabled={lines.length === 1}
                  onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={() => setLines((ls) => [...ls, { key: nextKey.current++, description: '', quantity: 1, unitPrice: 0 }])}
          >
            <Plus className="mr-2 h-4 w-4" />Serviço
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Cobrança</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div>
            <Label htmlFor="billingDay">Dia de cobrança (1 a 28)</Label>
            <Input
              id="billingDay"
              type="number"
              min={1}
              max={28}
              value={billingDay}
              onChange={(e) => setBillingDay(Number(e.target.value))}
            />
            {err('billingDay')}
          </div>
          <div>
            <Label htmlFor="startDate">Início</Label>
            <Input id="startDate" type="date" value={startDate} disabled={editing} onChange={(e) => setStartDate(e.target.value)} />
            {err('startDate')}
          </div>
          <div>
            <Label htmlFor="endDate">Término (opcional)</Label>
            <Input id="endDate" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            {err('endDate')}
          </div>
          <div className="md:col-span-3 space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={autoBill} onChange={(e) => setAutoBill(e.target.checked)} />
              Faturar automaticamente a OS gerada
            </label>
            {autoBill && (
              <div className="max-w-xs">
                <Label>{financeiro ? 'Forma de pagamento (opcional)' : 'Forma de pagamento'}</Label>
                <Select value={paymentMethod} onValueChange={(v) => setPaymentMethod(v === NO_METHOD ? '' : (v as PaymentMethodKey))}>
                  <SelectTrigger aria-label="Forma de pagamento"><SelectValue placeholder={financeiro ? 'A prazo (sem forma de pagamento)' : 'Selecione'} /></SelectTrigger>
                  <SelectContent>
                    {financeiro && <SelectItem value={NO_METHOD}>A prazo (gera conta a receber)</SelectItem>}
                    {PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>{paymentMethodLabel(m)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {err('paymentMethod')}
              </div>
            )}
            {autoBill && financeiro && !paymentMethod && (
              <div className="max-w-xs">
                <Label htmlFor="dueDays">Prazo de vencimento (dias após a cobrança)</Label>
                <Input id="dueDays" type="number" min={0} max={90} value={dueDays} onChange={(e) => setDueDays(Number(e.target.value))} />
                <p className="text-sm text-muted-foreground">Sem forma de pagamento, a OS é faturada a prazo em Contas a receber.</p>
                {err('dueDays')}
              </div>
            )}
            <div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={autoNfse}
                  disabled={!nfseEnabled}
                  onChange={(e) => setAutoNfse(e.target.checked)}
                />
                Emitir NFS-e automaticamente
              </label>
              {!nfseEnabled && <p className="text-sm text-muted-foreground">Disponível com o módulo NFS-e.</p>}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border p-4">
        <p className="text-base font-semibold">Valor mensal: {formatCurrency(monthly)}</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancelar</Button>
          <Button type="submit" disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {saving ? 'Salvando...' : initial ? 'Salvar alterações' : 'Criar contrato'}
          </Button>
        </div>
      </div>
    </form>
  );
}
