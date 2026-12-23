'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageLoading } from '@/components/ui/loading-spinner';
import { ErrorState } from '@/components/ui/states';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDre, type DreLine } from '@/hooks/use-finance';
import { formatCurrency } from '@/lib/currency';
import { formatCompetence } from '@/lib/labels';

function previousMonth(month: string) {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** Union of category names, current month order first. */
function mergeLines(current: DreLine[], previous: DreLine[]) {
  const names = [...new Set([...current, ...previous].map((l) => l.category))];
  const pick = (ls: DreLine[], c: string) => ls.find((l) => l.category === c)?.amount ?? 0;
  return names.map((c) => ({ category: c, current: pick(current, c), previous: pick(previous, c) }));
}

function Section({ title, current, previous, total }: { title: string; current: DreLine[]; previous: DreLine[]; total: { current: number; previous: number } }) {
  return (
    <>
      <TableRow className="bg-muted/50"><TableCell colSpan={3} className="font-semibold">{title}</TableCell></TableRow>
      {mergeLines(current, previous).map((l) => (
        <TableRow key={l.category}>
          <TableCell className="pl-6">{l.category}</TableCell>
          <TableCell className="text-right">{formatCurrency(l.current)}</TableCell>
          <TableCell className="text-right text-muted-foreground">{formatCurrency(l.previous)}</TableCell>
        </TableRow>
      ))}
      <TableRow>
        <TableCell className="font-medium">Total de {title.toLowerCase()}</TableCell>
        <TableCell className="text-right font-medium">{formatCurrency(total.current)}</TableCell>
        <TableCell className="text-right font-medium text-muted-foreground">{formatCurrency(total.previous)}</TableCell>
      </TableRow>
    </>
  );
}

export function DreView() {
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'));
  const valid = /^\d{4}-\d{2}$/.test(month);
  const { data, isLoading, isError, refetch } = useDre(month);

  return (
    <Card>
      <CardHeader>
        <CardTitle>DRE simplificado</CardTitle>
        <CardDescription>Regime de caixa: vendas fechadas e baixas do mês. Títulos em aberto não entram.</CardDescription>
        <Input type="month" className="w-44" aria-label="Mês" value={month} onChange={(e) => setMonth(e.target.value)} />
      </CardHeader>
      <CardContent>
        {!valid ? null : isLoading ? (
          <PageLoading />
        ) : isError || !data ? (
          <ErrorState title="Erro" message="Falha ao carregar o DRE" retry={() => refetch()} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Categoria</TableHead>
                <TableHead className="text-right">{formatCompetence(data.month)}</TableHead>
                <TableHead className="text-right">{formatCompetence(previousMonth(data.month))} (anterior)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <Section title="Receitas" current={data.receitas} previous={data.previous.receitas} total={{ current: data.totalReceitas, previous: data.previous.totalReceitas }} />
              <Section title="Despesas" current={data.despesas} previous={data.previous.despesas} total={{ current: data.totalDespesas, previous: data.previous.totalDespesas }} />
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-semibold">Resultado</TableCell>
                <TableCell className={`text-right font-semibold ${data.result < 0 ? 'text-red-600' : 'text-green-700'}`}>{formatCurrency(data.result)}</TableCell>
                <TableCell className={`text-right font-semibold ${data.previous.result < 0 ? 'text-red-600' : 'text-muted-foreground'}`}>{formatCurrency(data.previous.result)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
