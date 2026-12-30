'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ScanLine } from 'lucide-react';
import { toast } from 'sonner';
import { CardList } from '@/components/loyalty/card-list';
import { CardPanel } from '@/components/loyalty/card-panel';
import { QueryState } from '@/components/loyalty/query-state';
import { ScanDialog } from '@/components/loyalty/scan-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { lookupCard, useCard, useCards, useSearchTerm } from '@/hooks/use-loyalty';
import { usePermissions } from '@/hooks/use-permissions';
import { apiErrorMessage } from '@/lib/api';
import type { ProgramInput } from '@/types/loyalty';

export function CounterTab({ program, cardId }: { program: ProgramInput; cardId: string | null }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { canManageProducts: isManager } = usePermissions();
  const [q, setQ] = useState('');
  const [scanning, setScanning] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { term, pending } = useSearchTerm(q);
  const results = useCards(term, 20, !!term);
  const card = useCard(cardId);
  const searching = q.trim().length >= 3;

  const open = (id: string | null) => {
    setQ('');
    router.replace(id ? `/fidelidade?tab=balcao&card=${id}` : '/fidelidade?tab=balcao');
  };

  const openBySerial = async (serial: string) => {
    try {
      const found = await lookupCard(serial);
      queryClient.setQueryData(['loyalty', 'card', found.id], found);
      open(found.id);
    } catch (e) {
      // GAP: the contract has no state for a QR that matches no card of this tenant.
      toast.error(apiErrorMessage(e, 'Não foi possível abrir o cartão'));
    }
  };

  const body = () => {
    if (searching) {
      // GAP: no state defined for "search in flight"; plain spinner.
      if (pending || results.isLoading) return <LoadingSpinner className="py-8" />;
      if (!results.data) return <QueryState query={results} />;
      if (!results.data.length)
        return (
          <div className="space-y-2 py-6 text-center text-sm text-muted-foreground">
            <p>Nenhum cartão com esse celular. Mostre o QR de adesão para o cliente.</p>
            {/* GAP: cashiers cannot open Configurar, so they get no link to the join QR. */}
            {isManager && (
              <Link href="/fidelidade?tab=config#qr" className="inline-flex min-h-11 items-center underline underline-offset-4">
                Ver QR de adesão
              </Link>
            )}
          </div>
        );
      return <CardList cards={results.data} goal={program.goal} onSelect={open} />;
    }
    if (cardId) {
      // GAP: card from the URL that fails to load (e.g. deleted) reuses the generic error state.
      if (!card.data) return <QueryState query={card} />;
      return <CardPanel key={card.data.id} card={card.data} program={program} onDeleted={() => open(null)} />;
    }
    return <p className="py-6 text-center text-sm text-muted-foreground">Busque pelo celular ou leia o QR do cartão do cliente</p>;
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <div className="flex-1">
          <Label htmlFor="loyalty-search" className="sr-only">Celular ou nome</Label>
          <Input
            id="loyalty-search"
            ref={input}
            inputMode="search"
            autoComplete="off"
            maxLength={80}
            placeholder="Celular ou nome"
            className="h-12 bg-white"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Button variant="outline" className="h-12" onClick={() => setScanning(true)}>
          <ScanLine aria-hidden="true" />
          Ler QR
        </Button>
      </div>
      {body()}
      <ScanDialog open={scanning} onOpenChange={setScanning} onRead={openBySerial} fallbackFocus={input} />
    </div>
  );
}
