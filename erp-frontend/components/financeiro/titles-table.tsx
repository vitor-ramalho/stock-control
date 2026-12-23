'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Receipt } from 'lucide-react';
import { SettleDialog } from '@/components/financeiro/settle-dialog';
import { TitleDetailSheet } from '@/components/financeiro/title-detail-sheet';
import { TitleFormDialog } from '@/components/financeiro/title-form-dialog';
import { TitleStatusBadge } from '@/components/financeiro/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { PageLoading } from '@/components/ui/loading-spinner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCancelTitle, useCategories, useTitles, type FinanceTitle, type TitleFilters } from '@/hooks/use-finance';
import { formatCurrency } from '@/lib/currency';
import { formatDateOnly, TITLE_STATUSES, titleStatusLabel, titleTypeLabel, type TitleType } from '@/lib/labels';

const ALL = 'all';
const PAGE_SIZE = 20;

interface TitlesTableProps {
  type: TitleType;
  initialStatus?: TitleFilters['status'];
  initialDueFrom?: string;
  initialDueTo?: string;
}

export function TitlesTable({ type, initialStatus, initialDueFrom, initialDueTo }: TitlesTableProps) {
  const receber = type === 'receber';
  const [status, setStatus] = useState<string>(initialStatus ?? ALL);
  const [categoryId, setCategoryId] = useState<string>(ALL);
  const [dueFrom, setDueFrom] = useState(initialDueFrom ?? '');
  const [dueTo, setDueTo] = useState(initialDueTo ?? '');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<FinanceTitle | null>(null);
  const [settling, setSettling] = useState<FinanceTitle | null>(null);
  const [cancelling, setCancelling] = useState<FinanceTitle | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const cancel = useCancelTitle();
  const { data: categories } = useCategories({ kind: receber ? 'receita' : 'despesa', includeInactive: true });

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading, isError, refetch } = useTitles({
    type,
    status: status === ALL ? undefined : (status as TitleFilters['status']),
    categoryId: categoryId === ALL ? undefined : categoryId,
    dueFrom: dueFrom || undefined,
    dueTo: dueTo || undefined,
    search: search || undefined,
    page,
    pageSize: PAGE_SIZE,
  });

  const filtered = status !== ALL || categoryId !== ALL || !!dueFrom || !!dueTo || search !== '';
  const clearFilters = () => {
    setStatus(ALL);
    setCategoryId(ALL);
    setDueFrom('');
    setDueTo('');
    setSearchInput('');
    setPage(1);
  };
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const newButton = (
    <Button onClick={() => setCreating(true)}>
      <Plus className="mr-2 h-4 w-4" />
      Novo título
    </Button>
  );
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle>{titleTypeLabel(type)}</CardTitle>
            <CardDescription>Filtre por status, período, categoria ou busque pela descrição.</CardDescription>
          </div>
          {newButton}
        </div>
        <div className="flex flex-wrap items-end gap-3 pt-2">
          <Input
            className="w-full sm:w-64"
            placeholder="Buscar por descrição ou nome"
            aria-label="Buscar títulos"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
            <SelectTrigger className="w-40" aria-label="Filtrar por status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos os status</SelectItem>
              {[...TITLE_STATUSES, 'vencido' as const].map((s) => (
                <SelectItem key={s} value={s}>{titleStatusLabel(s)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={categoryId} onValueChange={(v) => { setCategoryId(v); setPage(1); }}>
            <SelectTrigger className="w-48" aria-label="Filtrar por categoria"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas as categorias</SelectItem>
              {categories?.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Input type="date" className="w-40" aria-label="Vencimento de" value={dueFrom} onChange={(e) => { setDueFrom(e.target.value); setPage(1); }} />
          <Input type="date" className="w-40" aria-label="Vencimento até" value={dueTo} onChange={(e) => { setDueTo(e.target.value); setPage(1); }} />
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <PageLoading />
        ) : isError ? (
          <ErrorState title="Erro" message="Falha ao carregar títulos" retry={() => refetch()} />
        ) : !data || data.items.length === 0 ? (
          filtered ? (
            <EmptyState
              icon={<Receipt className="h-12 w-12 text-muted-foreground mb-4" />}
              title="Nenhum título encontrado"
              description="Nenhum título corresponde aos filtros."
              action={<Button variant="outline" onClick={clearFilters}>Limpar filtros</Button>}
            />
          ) : (
            <EmptyState
              icon={<Receipt className="h-12 w-12 text-muted-foreground mb-4" />}
              title="Cadastre sua primeira conta"
              description={receber ? 'Registre o que você tem a receber.' : 'Registre o que você precisa pagar.'}
              action={newButton}
            />
          )
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Descrição</TableHead>
                  <TableHead>{receber ? 'Cliente' : 'Fornecedor'}</TableHead>
                  <TableHead>Vencimento</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="text-right">Saldo</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((t) => {
                  const open = t.status === 'aberto' || t.status === 'parcial';
                  return (
                    <TableRow key={t.id} className="cursor-pointer" onClick={() => setDetailId(t.id)}>
                      <TableCell className="font-medium">
                        {t.description}
                        {t.installmentCount && (
                          <span className="ml-2 text-xs text-muted-foreground">{t.installmentNumber}/{t.installmentCount}</span>
                        )}
                        <p className="text-xs font-normal text-muted-foreground">{t.categoryName}</p>
                      </TableCell>
                      <TableCell>{t.customerName ?? t.counterpartyName ?? '-'}</TableCell>
                      <TableCell>{formatDateOnly(t.dueDate)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(t.amount)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(t.balance)}</TableCell>
                      <TableCell><TitleStatusBadge title={t} /></TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {open && <Button size="sm" onClick={stop(() => setSettling(t))}>{receber ? 'Receber' : 'Pagar'}</Button>}
                          {open && <Button size="sm" variant="outline" onClick={stop(() => setEditing(t))}>Editar</Button>}
                          {open && t.paidAmount === 0 && (
                            <Button size="sm" variant="outline" onClick={stop(() => setCancelling(t))}>Cancelar</Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between pt-4">
              <p className="text-sm text-muted-foreground">
                Página {data.page} de {totalPages} · {data.total} títulos
              </p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  <ChevronLeft className="h-4 w-4" /> Anterior
                </Button>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                  Próxima <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </>
        )}
      </CardContent>

      {creating && <TitleFormDialog type={type} open onOpenChange={setCreating} />}
      {editing && <TitleFormDialog key={editing.id} type={type} title={editing} open onOpenChange={(o) => !o && setEditing(null)} />}
      {settling && <SettleDialog key={settling.id} title={settling} open onOpenChange={(o) => !o && setSettling(null)} />}
      <ConfirmDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        title="Cancelar título?"
        description={`"${cancelling?.description ?? ''}" será cancelado e deixa de contar nos saldos.`}
        confirmText="Cancelar título"
        cancelText="Voltar"
        variant="destructive"
        onConfirm={() => cancelling && cancel.mutate(cancelling.id)}
      />
      <TitleDetailSheet id={detailId} onClose={() => setDetailId(null)} />
    </Card>
  );
}
