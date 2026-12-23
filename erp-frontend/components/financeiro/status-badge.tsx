import { Badge } from '@/components/ui/badge';
import type { FinanceTitle } from '@/hooks/use-finance';
import { titleStatusLabel } from '@/lib/labels';

/** Overdue wins over aberto/parcial (derived by the API, never stored). */
export function TitleStatusBadge({ title }: { title: Pick<FinanceTitle, 'status' | 'overdue'> }) {
  if (title.overdue) return <Badge className="border-transparent bg-red-100 text-red-800">Vencido</Badge>;
  const cls: Record<string, string> = {
    aberto: 'border-transparent bg-blue-100 text-blue-800',
    parcial: 'border-transparent bg-amber-100 text-amber-800',
    pago: 'border-transparent bg-green-600 text-white',
    cancelado: 'border-transparent bg-gray-200 text-gray-800',
  };
  return <Badge className={cls[title.status]}>{titleStatusLabel(title.status)}</Badge>;
}
