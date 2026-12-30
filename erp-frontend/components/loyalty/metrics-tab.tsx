'use client';

import { format } from 'date-fns';
import { QueryState } from '@/components/loyalty/query-state';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useMetrics } from '@/hooks/use-loyalty';
import { ORIGIN_LABEL, signed } from '@/lib/loyalty';

const when = (iso: string) => format(new Date(iso), 'dd/MM HH:mm');

export function MetricsTab() {
  const metrics = useMetrics();
  const m = metrics.data;
  if (!m) return <QueryState query={metrics} />;
  const stats = [
    ['Cartões emitidos', m.cardsIssued],
    ['Ativos nos últimos 30 dias', m.cardsActive30d],
    ['Prêmios entregues', m.rewardsRedeemed],
    ['Última atividade', m.lastActivityAt ? when(m.lastActivityAt) : '—'],
  ] as const;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {stats.map(([label, value]) => (
          <Card key={label} className="gap-2 py-4">
            <CardHeader className="px-4">
              <CardTitle className="text-sm font-medium">{label}</CardTitle>
            </CardHeader>
            <CardContent className="px-4 text-2xl font-bold">{value}</CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Últimos créditos</CardTitle>
        </CardHeader>
        <CardContent>
          {m.recentCredits.length ? (
            <ul className="divide-y">
              {m.recentCredits.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{c.customerName ?? 'Cliente excluído'}</p>
                    <p className="text-sm text-muted-foreground">{when(c.createdAt)}</p>
                  </div>
                  <Badge variant="outline">{ORIGIN_LABEL[c.origin]}</Badge>
                  <span className="font-semibold">{signed(c.points)}</span>
                </li>
              ))}
            </ul>
          ) : (
            // GAP: empty "Últimos créditos" is not in the contract; reuses the history copy.
            <p className="text-sm text-muted-foreground">Sem movimentações ainda.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
