'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSearchCustomers } from '@/hooks/use-customers';
import { useProducts } from '@/hooks/use-products';
import type { ServiceOrder, ServiceOrderInput } from '@/hooks/use-service-orders';
import { formatCurrency } from '@/lib/currency';
import type { Customer } from '@/types';

interface Line {
  key: number;
  type: 'service' | 'part';
  productId: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

const toLocalInput = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

interface Props {
  initial?: ServiceOrder;
  saving: boolean;
  onSubmit: (data: ServiceOrderInput) => void;
  onCancel: () => void;
}

export function OrderForm({ initial, saving, onSubmit, onCancel }: Props) {
  const [customer, setCustomer] = useState<Customer | undefined>(initial?.customer);
  const [customerQuery, setCustomerQuery] = useState('');
  const nextKey = useRef(initial?.items?.length ?? 1);
  const [lines, setLines] = useState<Line[]>(
    initial?.items?.map((i, idx) => ({
      key: idx,
      type: i.type,
      productId: i.productId ?? '',
      description: i.description,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    })) ?? [{ key: 0, type: 'service', productId: '', description: '', quantity: 1, unitPrice: 0 }],
  );
  const [discount, setDiscount] = useState(initial?.discount ?? 0);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [professionalName, setProfessionalName] = useState(initial?.professionalName ?? '');
  const [scheduledAt, setScheduledAt] = useState(toLocalInput(initial?.scheduledAt));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const { data: found } = useSearchCustomers(customerQuery);
  const { data: products } = useProducts();
  const activeProducts = useMemo(() => (products ?? []).filter((p) => p.isActive), [products]);

  const subtotal = round2(lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0));
  const total = round2(subtotal - discount);

  const patch = (key: number, p: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const addLine = (type: Line['type']) =>
    setLines((ls) => [...ls, { key: nextKey.current++, type, productId: '', description: '', quantity: 1, unitPrice: 0 }]);

  const pickProduct = (key: number, productId: string) => {
    const p = activeProducts.find((x) => x.id === productId);
    if (p) patch(key, { productId, description: p.name, unitPrice: Number(p.price) });
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!customer) e.customer = 'Selecione o cliente';
    lines.forEach((l) => {
      if (l.type === 'part' && !l.productId) e[`product-${l.key}`] = 'Selecione o produto';
      if (l.type === 'service' && !l.description.trim()) e[`desc-${l.key}`] = 'Informe a descrição';
      if (!(l.quantity > 0)) e[`qty-${l.key}`] = 'Quantidade deve ser maior que zero';
      else if (l.type === 'part' && !Number.isInteger(l.quantity)) e[`qty-${l.key}`] = 'Quantidade deve ser inteira';
    });
    if (discount > subtotal) e.discount = 'O desconto não pode exceder o subtotal';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!validate() || !customer) return;
    onSubmit({
      customerId: customer.id,
      items: lines.map((l) => ({
        type: l.type,
        productId: l.type === 'part' ? l.productId : undefined,
        description: l.description.trim(),
        quantity: l.quantity,
        unitPrice: l.unitPrice,
      })),
      discount,
      notes: notes.trim() || undefined,
      professionalName: professionalName.trim() || undefined,
      scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
    });
  };

  const err = (k: string) => errors[k] && <p className="text-sm text-destructive mt-1">{errors[k]}</p>;

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <Card>
        <CardHeader><CardTitle>Cliente</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {customer ? (
            <div className="flex items-center justify-between rounded-md border p-3">
              <span>{customer.name}{customer.document ? ` · ${customer.document}` : ''}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => setCustomer(undefined)}>Trocar</Button>
            </div>
          ) : (
            <>
              <Input
                aria-label="Buscar cliente"
                placeholder="Buscar cliente por nome (mín. 2 letras)"
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
              />
              {found?.length ? (
                <ul className="rounded-md border divide-y">
                  {found.map((c) => (
                    <li key={c.id}>
                      <button type="button" className="w-full px-3 py-2 text-left hover:bg-muted" onClick={() => setCustomer(c)}>
                        {c.name}{c.document ? ` · ${c.document}` : ''}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {customerQuery.trim().length >= 2 && found?.length === 0 && (
                <p className="text-sm text-muted-foreground">Nenhum cliente encontrado.</p>
              )}
              <p className="text-sm text-muted-foreground">
                Cliente novo? <Link href="/customers" className="underline">Cadastre em Clientes</Link>.
              </p>
              {err('customer')}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Itens</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {lines.map((l, idx) => (
            <div key={l.key} className="grid gap-3 rounded-md border p-3 md:grid-cols-12">
              <div className="md:col-span-5">
                <Label>{l.type === 'part' ? 'Peça' : 'Serviço'}</Label>
                {l.type === 'part' ? (
                  <Select value={l.productId} onValueChange={(v) => pickProduct(l.key, v)}>
                    <SelectTrigger aria-label={`Produto da linha ${idx + 1}`}><SelectValue placeholder="Selecione o produto" /></SelectTrigger>
                    <SelectContent>
                      {activeProducts.map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.name} (estoque: {p.quantity})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    aria-label={`Descrição da linha ${idx + 1}`}
                    value={l.description}
                    maxLength={255}
                    onChange={(e) => patch(l.key, { description: e.target.value })}
                  />
                )}
                {err(`product-${l.key}`)}
                {err(`desc-${l.key}`)}
              </div>
              <div className="md:col-span-2">
                <Label>Qtd</Label>
                <Input
                  type="number"
                  min={l.type === 'part' ? 1 : 0.001}
                  step={l.type === 'part' ? 1 : 0.001}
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
                <p className="pt-2 font-medium">{formatCurrency(round2(l.quantity * l.unitPrice))}</p>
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
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => addLine('service')}><Plus className="mr-2 h-4 w-4" />Serviço</Button>
            <Button type="button" variant="outline" onClick={() => addLine('part')}><Plus className="mr-2 h-4 w-4" />Peça</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Detalhes</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div>
            <Label htmlFor="professional">Profissional</Label>
            <Input id="professional" maxLength={150} value={professionalName} onChange={(e) => setProfessionalName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="scheduledAt">Agendada para</Label>
            <Input id="scheduledAt" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="discount">Desconto</Label>
            <CurrencyInput id="discount" value={discount} onValueChange={setDiscount} />
            {err('discount')}
          </div>
          <div className="md:col-span-2">
            <Label htmlFor="notes">Observações</Label>
            <Input id="notes" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border p-4">
        <dl className="space-y-1 text-sm">
          <div className="flex gap-6"><dt className="w-24 text-muted-foreground">Subtotal</dt><dd>{formatCurrency(subtotal)}</dd></div>
          <div className="flex gap-6"><dt className="w-24 text-muted-foreground">Desconto</dt><dd>- {formatCurrency(discount)}</dd></div>
          <div className="flex gap-6 text-base font-semibold"><dt className="w-24">Total</dt><dd>{formatCurrency(total)}</dd></div>
        </dl>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancelar</Button>
          <Button type="submit" disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {saving ? 'Salvando...' : initial ? 'Salvar alterações' : 'Criar OS'}
          </Button>
        </div>
      </div>
    </form>
  );
}
