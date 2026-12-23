'use client';

import { useState } from 'react';
import { differenceInCalendarDays, endOfMonth, format, startOfMonth } from 'date-fns';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCashFlow } from '@/hooks/use-finance';
import { formatCurrency } from '@/lib/currency';
import { formatCompetence, formatDateOnly } from '@/lib/labels';

const fmt = (d: Date) => format(d, 'yyyy-MM-dd');

export function CashFlowView() {
  const [from, setFrom] = useState(fmt(startOfMonth(new Date())));
  const [to, setTo] = useState(fmt(endOfMonth(new Date())));
  const [groupBy, setGroupBy] = useState<'day' | 'month'>('day');
  const span = differenceInCalendarDays(new Date(to), new Date(from));
  const rangeError = !from || !to ? 'Informe o período' : span < 0 ? 'A data final deve ser posterior à inicial' : span > 366 ? 'O período máximo é de 366 dias' : null;
  const { data, isLoading, isError, refetch } = useCashFlow({ from, to, groupBy });
  const bucketLabel = (key: string) => (groupBy === 'month' ? formatCompetence(key.slice(0, 7)) : formatDateOnly(key));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Fluxo de caixa</CardTitle>
        <CardDescription>Realizado (entradas e saídas já ocorridas) e previsto (títulos em aberto).</CardDescription>
        <div className="flex flex-wrap items-end gap-3 pt-2">
          <Input type="date" className="w-40" aria-label="De" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input type="date" className="w-40" aria-label="Até" value={to} onChange={(e) => setTo(e.target.value)} />
          <div className="flex gap-1" role="group" aria-label="Agrupar por">
            <Button size="sm" variant={groupBy === 'day' ? 'default' : 'outline'} onClick={() => setGroupBy('day')}>Dia</Button>
            <Button size="sm" variant={groupBy === 'month' ? 'default' : 'outline'} onClick={() => setGroupBy('month')}>Mês</Button>
          </div>
        </div>
        {rangeError && <p className="text-sm text-destructive">{rangeError}</p>}
      </CardHeader>
      <CardContent>
        {rangeError ? null : isLoading ? (
          <PageLoading />
        ) : isError || !data ? (
          <ErrorState title="Erro" message="Falha ao carregar o fluxo de caixa" retry={() => refetch()} />
        ) : data.buckets.length === 0 ? (
          <EmptyState title="Sem movimentações no período" />
        ) : (
          <>
            {(data.overdue.in > 0 || data.overdue.out > 0) && (
              <div className="mb-4 flex flex-wrap gap-6 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                <span className="font-semibold">Vencidos (em aberto)</span>
                <span>A receber: {formatCurrency(data.overdue.in)}</span>
                <span>A pagar: {formatCurrency(data.overdue.out)}</span>
              </div>
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{groupBy === 'month' ? 'Mês' : 'Dia'}</TableHead>
                  <TableHead className="text-right">Entradas realizadas</TableHead>
                  <TableHead className="text-right">Saídas realizadas</TableHead>
                  <TableHead className="text-right">Entradas previstas</TableHead>
                  <TableHead className="text-right">Saídas previstas</TableHead>
                  <TableHead className="text-right">Saldo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.buckets.map((b) => (
                  <TableRow key={b.key}>
                    <TableCell className="font-medium">{bucketLabel(b.key)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(b.realizedIn)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(b.realizedOut)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(b.forecastIn)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(b.forecastOut)}</TableCell>
                    <TableCell className={`text-right font-medium ${b.balance < 0 ? 'text-red-600' : ''}`}>{formatCurrency(b.balance)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="font-semibold">Total</TableCell>
                  <TableCell className="text-right font-semibold">{formatCurrency(data.totals.realizedIn)}</TableCell>
                  <TableCell className="text-right font-semibold">{formatCurrency(data.totals.realizedOut)}</TableCell>
                  <TableCell className="text-right font-semibold">{formatCurrency(data.totals.forecastIn)}</TableCell>
                  <TableCell className="text-right font-semibold">{formatCurrency(data.totals.forecastOut)}</TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </>
        )}
      </CardContent>
    </Card>
  );
}
