'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CardList } from '@/components/loyalty/card-list';
import { QueryState } from '@/components/loyalty/query-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCards, useSearchTerm } from '@/hooks/use-loyalty';

export function CustomersTab() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const { term } = useSearchTerm(q);
  const cards = useCards(term, 100);

  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="customers-search" className="sr-only">Celular ou nome</Label>
        <Input
          id="customers-search"
          inputMode="search"
          autoComplete="off"
          maxLength={80}
          placeholder="Celular ou nome"
          className="h-12 bg-white"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {!cards.data ? (
        <QueryState query={cards} />
      ) : cards.data.length ? (
        <CardList cards={cards.data} onSelect={(id) => router.replace(`/fidelidade?tab=balcao&card=${id}`)} />
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {/* GAP: the contract has no copy for a filtered list with no match. */}
          {term ? 'Nenhum cartão encontrado.' : 'Nenhum cliente aderiu ainda.'}
        </p>
      )}
    </div>
  );
}
