'use client';

import { format } from 'date-fns';
import { Gift, Plus, SlidersHorizontal, Undo2 } from 'lucide-react';
import { QueryState } from '@/components/loyalty/query-state';
import { Badge } from '@/components/ui/badge';
import { useMovements } from '@/hooks/use-loyalty';
import { ORIGIN_LABEL, signed } from '@/lib/loyalty';
import type { MovementKind } from '@/types/loyalty';

const KIND: Record<MovementKind, { icon: typeof Plus; label: string }> = {
  credit: { icon: Plus, label: 'Crédito' },
  reversal: { icon: Undo2, label: 'Estorno' },
  redeem: { icon: Gift, label: 'Resgate' },
  adjust: { icon: SlidersHorizontal, label: 'Ajuste' },
};

export function HistoryTab() {
  const movements = useMovements();
  if (!movements.data) return <QueryState query={movements} />;
  if (!movements.data.length) return <p className="py-6 text-center text-sm text-muted-foreground">Sem movimentações ainda.</p>;

  return (
    <ul className="divide-y rounded-lg border bg-white">
      {movements.data.map((m) => {
        const { icon: Icon, label } = KIND[m.kind];
        return (
          <li key={m.id} className="flex items-start gap-3 px-4 py-3">
            <Icon className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" role="img" aria-label={label} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{m.customerName ?? 'Cliente excluído'}</p>
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <Badge variant="outline">{ORIGIN_LABEL[m.origin]}</Badge>
                {format(new Date(m.createdAt), 'dd/MM HH:mm')}
              </p>
              {m.reason && <p className="text-sm break-words text-muted-foreground">{m.reason}</p>}
            </div>
            <div className="shrink-0 text-right">
              <p className="font-semibold">{signed(m.points)}</p>
              <p className="text-sm text-muted-foreground">saldo {m.balanceAfter}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
