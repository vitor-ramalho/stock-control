'use client';

import { useState } from 'react';
import { BellOff, MessageCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageLoading } from '@/components/ui/loading-spinner';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useMarkReminded, useTodayReminders } from '@/hooks/use-charges';
import { formatCurrency } from '@/lib/currency';
import { formatDateOnly } from '@/lib/labels';
import type { ReminderGroup, ReminderItem } from '@/types/cobranca';

const groupTitle = (g: ReminderGroup) =>
  g.offset < 0 ? `Vence em ${-g.offset} dia${g.offset === -1 ? '' : 's'} (D${g.offset})` : g.offset === 0 ? 'Vence hoje (D0)' : `Atrasada há ${g.offset} dia${g.offset === 1 ? '' : 's'} (D+${g.offset})`;

export function RemindersView() {
  const { data, isLoading, isError, refetch } = useTodayReminders();
  const mark = useMarkReminded();
  // The server drops reminded items on refetch; keep them here so the "Enviado" badge stays visible.
  const [sent, setSent] = useState<{ offset: number; item: ReminderItem }[]>([]);

  if (isLoading) return <PageLoading />;
  if (isError || !data) return <ErrorState title="Erro" message="Falha ao carregar lembretes" retry={() => refetch()} />;

  const offsets = [...new Set([...data.groups.map((g) => g.offset), ...sent.map((s) => s.offset)])].sort((a, b) => a - b);
  if (offsets.length === 0) {
    return (
      <EmptyState
        icon={<BellOff className="h-12 w-12 text-muted-foreground mb-4" />}
        title="Nada para lembrar hoje"
        description="Nenhuma cobrança cai nos dias de lembrete configurados."
      />
    );
  }

  const onWhatsApp = (offset: number, item: ReminderItem) => {
    // The anchor opens wa.me itself (user gesture); this only records that the reminder went out.
    mark.mutate(
      { chargeId: item.chargeId, offset },
      { onSuccess: () => setSent((s) => [...s, { offset, item }]) },
    );
  };

  return (
    <div className="space-y-4">
      {offsets.map((offset) => {
        const group = data.groups.find((g) => g.offset === offset);
        const gone = sent.filter((s) => s.offset === offset).map((s) => s.item);
        const pending = group?.items.filter((i) => !gone.some((g) => g.chargeId === i.chargeId)) ?? [];
        const kind = group?.kind ?? (offset < 0 ? 'antes' : offset === 0 ? 'hoje' : 'atraso');
        return (
          <Card key={offset}>
            <CardHeader>
              <CardTitle className="text-base">{groupTitle({ offset, kind, items: [] })}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {[...pending.map((i) => ({ i, done: false })), ...gone.map((i) => ({ i, done: true }))].map(({ i, done }) => (
                  <li key={i.chargeId} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div>
                      <p className="font-medium">{i.customerName ?? 'Cliente'}</p>
                      <p className="text-muted-foreground">{formatCurrency(i.amountDue)} · vence {formatDateOnly(i.dueDate)}</p>
                    </div>
                    {done ? (
                      <Badge className="border-transparent bg-green-600 text-white">Enviado</Badge>
                    ) : i.waUrl ? (
                      <Button size="sm" asChild>
                        <a href={i.waUrl} target="_blank" rel="noopener noreferrer" onClick={() => onWhatsApp(offset, i)}>
                          <MessageCircle className="mr-1 h-4 w-4" /> Enviar no WhatsApp
                        </a>
                      </Button>
                    ) : (
                      <Button size="sm" disabled title="Cliente sem telefone">Cliente sem telefone</Button>
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
