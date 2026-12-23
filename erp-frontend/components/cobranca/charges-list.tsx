'use client';

import { useState } from 'react';
import { ChevronLeft, ChevronRight, QrCode } from 'lucide-react';
import { ChargeStateBadge } from '@/components/cobranca/charge-state-badge';
import { TitleDetailSheet } from '@/components/financeiro/title-detail-sheet';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCharges } from '@/hooks/use-charges';
import { formatCurrency } from '@/lib/currency';
import { CHARGE_STATE_LABELS, formatDateOnly } from '@/lib/labels';
import Link from 'next/link';

const ALL = 'all';
const PAGE_SIZE = 20;

export function ChargesList() {
  const [state, setState] = useState(ALL);
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useCharges({
    state: state === ALL ? undefined : state,
    dueFrom: dueFrom || undefined,
    dueTo: dueTo || undefined,
    page,
    pageSize: PAGE_SIZE,
  });
  const filtered = state !== ALL || !!dueFrom || !!dueTo;
  const clear = () => {
    setState(ALL);
    setDueFrom('');
    setDueTo('');
    setPage(1);
  };
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-end gap-3">
          <Select value={state} onValueChange={(v) => { setState(v); setPage(1); }}>
            <SelectTrigger className="w-40" aria-label="Filtrar por situação"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas as situações</SelectItem>
              {Object.entries(CHARGE_STATE_LABELS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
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
          <ErrorState title="Erro" message="Falha ao carregar cobranças" retry={() => refetch()} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={<QrCode className="h-12 w-12 text-muted-foreground mb-4" />}
            title="Nenhuma cobrança"
            description={filtered ? 'Nenhuma cobrança corresponde aos filtros.' : 'Gere a primeira cobrança a partir de uma conta a receber.'}
            action={
              filtered ? (
                <Button variant="outline" onClick={clear}>Limpar filtros</Button>
              ) : (
                <Button asChild><Link href="/financeiro?tab=receber">Ir para contas a receber</Link></Button>
              )
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Descrição</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Vencimento</TableHead>
                  <TableHead className="text-right">A cobrar</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((c) => (
                  <TableRow key={c.id} className="cursor-pointer" onClick={() => setDetailId(c.titleId)}>
                    <TableCell className="font-medium">{c.title.description}</TableCell>
                    <TableCell>{c.title.customerName ?? '-'}</TableCell>
                    <TableCell>{formatDateOnly(c.title.dueDate)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(c.amountDue)}</TableCell>
                    <TableCell><ChargeStateBadge state={c.state} /></TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setDetailId(c.titleId); }}>
                        Abrir
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between pt-4">
              <p className="text-sm text-muted-foreground">Página {page} de {totalPages} · {data.total} cobranças</p>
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
      <TitleDetailSheet id={detailId} onClose={() => setDetailId(null)} />
    </Card>
  );
}
