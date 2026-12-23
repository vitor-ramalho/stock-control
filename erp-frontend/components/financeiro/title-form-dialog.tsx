'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Loader2 } from 'lucide-react';
import { CustomerPicker } from '@/components/customer-picker';
import { Button } from '@/components/ui/button';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  useCategories,
  useCreateTitles,
  usePreviewTitles,
  useUpdateTitle,
  type FinanceTitle,
  type TitleInput,
} from '@/hooks/use-finance';
import { apiErrorMessage } from '@/hooks/use-service-orders';
import { formatCurrency } from '@/lib/currency';
import { formatDateOnly, type TitleType } from '@/lib/labels';
import type { Customer } from '@/types';

type Mode = 'none' | 'parcelas' | 'repetir';

interface Props {
  type: TitleType;
  /** Present = edit mode (PATCH). */
  title?: FinanceTitle;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Mount per use (key) so state starts from `title`. */
export function TitleFormDialog({ type, title, open, onOpenChange }: Props) {
  const editing = !!title;
  const receber = type === 'receber';
  const kind = receber ? 'receita' : 'despesa';
  // After a payment the backend locks amount, date and party (TITLE_LOCKED_FIELDS).
  const locked = !!title && title.paidAmount > 0;
  const { data: categories } = useCategories({ kind });
  const create = useCreateTitles();
  const update = useUpdateTitle(title?.id ?? '');
  const preview = usePreviewTitles();

  const [description, setDescription] = useState(title?.description ?? '');
  const [categoryId, setCategoryId] = useState(title?.categoryId ?? '');
  const [customer, setCustomer] = useState<Customer | undefined>(
    title?.customerId ? ({ id: title.customerId, name: title.customerName ?? '' } as Customer) : undefined,
  );
  const [counterparty, setCounterparty] = useState(title?.counterpartyName ?? '');
  const [dueDate, setDueDate] = useState(title?.dueDate.slice(0, 10) ?? format(new Date(), 'yyyy-MM-dd'));
  const [amount, setAmount] = useState(title?.amount ?? 0);
  const [notes, setNotes] = useState(title?.notes ?? '');
  const [mode, setMode] = useState<Mode>('none');
  const [count, setCount] = useState(3);
  const [error, setError] = useState<string | null>(null);

  const scheduled = mode !== 'none' && !editing;
  const input: TitleInput = {
    type,
    description: description.trim(),
    categoryId,
    customerId: receber ? customer?.id : undefined,
    counterpartyName: !receber && counterparty.trim() ? counterparty.trim() : undefined,
    dueDate,
    amount,
    notes: notes.trim() || undefined,
    schedule: scheduled ? { mode: mode as 'parcelas' | 'repetir', count } : undefined,
  };
  const countOk = Number.isInteger(count) && count >= 2 && count <= 60;
  const valid = !!input.description && !!categoryId && !!dueDate && amount > 0 && (!scheduled || countOk);

  // Backend owns the split (frontend never re-implements it); debounce while typing.
  const { mutate: runPreview, reset: resetPreview } = preview;
  const previewKey = scheduled && valid ? JSON.stringify(input) : null;
  useEffect(() => {
    if (!previewKey) return resetPreview();
    const t = setTimeout(() => runPreview(JSON.parse(previewKey) as TitleInput), 300);
    return () => clearTimeout(t);
  }, [previewKey, runPreview, resetPreview]);

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!valid) return;
    setError(null);
    const opts = {
      onSuccess: () => onOpenChange(false),
      onError: (e: unknown) => setError(apiErrorMessage(e, 'Falha ao salvar o título')),
    };
    if (editing) {
      update.mutate(
        {
          description: input.description,
          categoryId,
          notes: notes.trim(),
          ...(locked ? {} : { dueDate, amount, customerId: input.customerId, counterpartyName: counterparty.trim() }),
        },
        opts,
      );
    } else create.mutate(input, opts);
  };

  const saving = create.isPending || update.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar título' : receber ? 'Nova conta a receber' : 'Nova conta a pagar'}</DialogTitle>
            <DialogDescription>
              {locked ? 'Há baixas registradas: valor, vencimento e favorecido não podem ser alterados.' : 'Preencha os dados do título.'}
            </DialogDescription>
          </DialogHeader>

          <div>
            <Label htmlFor="title-description">Descrição</Label>
            <Input id="title-description" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div>
            <Label>Categoria</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger aria-label="Categoria"><SelectValue placeholder="Selecione" /></SelectTrigger>
              <SelectContent>
                {categories?.filter((c) => c.active || c.id === title?.categoryId).map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {receber ? (
            <div className="space-y-2">
              <Label>Cliente (opcional)</Label>
              <CustomerPicker customer={customer} onChange={setCustomer} readOnly={locked} />
            </div>
          ) : (
            <div>
              <Label htmlFor="title-counterparty">Fornecedor (opcional)</Label>
              <Input
                id="title-counterparty"
                maxLength={120}
                value={counterparty}
                disabled={locked}
                onChange={(e) => setCounterparty(e.target.value)}
              />
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="title-amount">{scheduled && mode === 'parcelas' ? 'Valor total' : 'Valor'}</Label>
              <CurrencyInput id="title-amount" value={amount} disabled={locked} onValueChange={setAmount} />
            </div>
            <div>
              <Label htmlFor="title-due">{scheduled ? 'Primeiro vencimento' : 'Vencimento'}</Label>
              <Input id="title-due" type="date" value={dueDate} disabled={locked} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>

          {!editing && (
            <div className="space-y-3 rounded-md border p-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label>Recorrência</Label>
                  <Select value={mode} onValueChange={(v) => setMode(v as Mode)}>
                    <SelectTrigger aria-label="Parcelamento"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">À vista (um título)</SelectItem>
                      <SelectItem value="parcelas">Parcelar o valor total</SelectItem>
                      <SelectItem value="repetir">Repetir todo mês</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {scheduled && (
                  <div>
                    <Label htmlFor="title-count">{mode === 'parcelas' ? 'Parcelas (2 a 60)' : 'Meses (2 a 60)'}</Label>
                    <Input
                      id="title-count"
                      type="number"
                      min={2}
                      max={60}
                      value={count}
                      onChange={(e) => setCount(Number(e.target.value))}
                    />
                    {!countOk && <p className="text-sm text-destructive mt-1">Informe de 2 a 60</p>}
                  </div>
                )}
              </div>
              {scheduled && preview.isPending && <p className="text-sm text-muted-foreground">Calculando parcelas...</p>}
              {scheduled && preview.isError && (
                <p className="text-sm text-destructive">{apiErrorMessage(preview.error, 'Falha ao calcular as parcelas')}</p>
              )}
              {scheduled && preview.data && (
                <div className="max-h-48 overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Parcela</TableHead>
                        <TableHead>Vencimento</TableHead>
                        <TableHead className="text-right">Valor</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {preview.data.map((r) => (
                        <TableRow key={r.installmentNumber}>
                          <TableCell>{r.installmentNumber}/{r.installmentCount}</TableCell>
                          <TableCell>{formatDateOnly(r.dueDate)}</TableCell>
                          <TableCell className="text-right">{formatCurrency(r.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}

          <div>
            <Label htmlFor="title-notes">Observações (opcional)</Label>
            <Input id="title-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancelar</Button>
            <Button type="submit" disabled={!valid || saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing ? 'Salvar alterações' : scheduled ? `Criar ${count} títulos` : 'Criar título'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
