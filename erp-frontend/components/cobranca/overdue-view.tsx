'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, PartyPopper } from 'lucide-react';
import { TitleDetailSheet } from '@/components/financeiro/title-detail-sheet';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useOverdue } from '@/hooks/use-charges';
import { formatCurrency } from '@/lib/currency';
import { formatDateOnly } from '@/lib/labels';

export function OverdueView() {
  const { data, isLoading, isError, refetch } = useOverdue();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [detailId, setDetailId] = useState<string | null>(null);

  if (isLoading) return <PageLoading />;
  if (isError || !data) return <ErrorState title="Erro" message="Falha ao carregar inadimplência" retry={() => refetch()} />;
  if (data.customers.length === 0) {
    return (
      <EmptyState
        icon={<PartyPopper className="h-12 w-12 text-muted-foreground mb-4" />}
        title="Ninguém em atraso"
        description="Nenhuma conta a receber vencida."
      />
    );
  }

  const toggle = (key: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (!n.delete(key)) n.add(key);
      return n;
    });
  const { kpis } = data;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card><CardHeader><CardDescription>Total em atraso</CardDescription><CardTitle className="text-2xl text-red-700">{formatCurrency(kpis.totalOverdue)}</CardTitle></CardHeader></Card>
        <Card><CardHeader><CardDescription>Clientes em atraso</CardDescription><CardTitle className="text-2xl">{kpis.customers}</CardTitle></CardHeader></Card>
        <Card><CardHeader><CardDescription>Maior atraso</CardDescription><CardTitle className="text-2xl">{kpis.oldestDaysLate} dias</CardTitle></CardHeader></Card>
      </div>
      <Card>
        <CardContent className="divide-y p-0">
          {data.customers.map((c) => {
            const key = c.customerId ?? c.name;
            const expanded = open.has(key);
            return (
              <div key={key}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => toggle(key)}
                  className="flex w-full items-center justify-between gap-2 p-4 text-left hover:bg-muted/50"
                >
                  <span className="flex items-center gap-2 font-medium">
                    {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    {c.name}
                    <span className="text-sm font-normal text-muted-foreground">{c.rows.length} título{c.rows.length === 1 ? '' : 's'}</span>
                  </span>
                  <span className="font-semibold text-red-700">{formatCurrency(c.total)}</span>
                </button>
                {expanded && (
                  <div className="px-4 pb-4">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Descrição</TableHead>
                          <TableHead>Vencimento</TableHead>
                          <TableHead className="text-right">Dias</TableHead>
                          <TableHead className="text-right">Saldo</TableHead>
                          <TableHead className="text-right">Multa + juros</TableHead>
                          <TableHead className="text-right">Total</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {c.rows.map((r) => (
                          <TableRow key={r.titleId} className="cursor-pointer" onClick={() => setDetailId(r.titleId)}>
                            <TableCell>{r.description}</TableCell>
                            <TableCell>{formatDateOnly(r.dueDate)}</TableCell>
                            <TableCell className="text-right">{r.daysLate}</TableCell>
                            <TableCell className="text-right">{formatCurrency(r.balance)}</TableCell>
                            <TableCell className="text-right">{formatCurrency(r.fine + r.interest)}</TableCell>
                            <TableCell className="text-right font-medium">{formatCurrency(r.total)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
      <TitleDetailSheet id={detailId} onClose={() => setDetailId(null)} />
    </div>
  );
}
