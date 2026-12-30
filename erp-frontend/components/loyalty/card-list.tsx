import { format } from 'date-fns';
import { maskPhone, pointsLabel } from '@/lib/loyalty';
import type { LoyaltyCard } from '@/types/loyalty';

/** Tap list of cards: the counter shows points/goal, the Clientes tab shows points and last activity. */
export function CardList({ cards, goal, onSelect }: { cards: LoyaltyCard[]; goal?: number; onSelect: (id: string) => void }) {
  return (
    <ul className="divide-y rounded-lg border bg-white">
      {cards.map((c) => (
        <li key={c.id}>
          <button
            type="button"
            onClick={() => onSelect(c.id)}
            className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-muted/50"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">{c.customerName}</span>
              <span className="block text-sm text-muted-foreground">{maskPhone(c.phoneE164)}</span>
            </span>
            {goal ? (
              <span className="shrink-0 font-semibold">{c.points}/{goal}</span>
            ) : (
              <span className="shrink-0 text-right">
                <span className="block font-semibold">{pointsLabel(c.points)}</span>
                <span className="block text-sm text-muted-foreground">
                  {c.lastActivityAt ? format(new Date(c.lastActivityAt), 'dd/MM HH:mm') : '—'}
                </span>
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}
