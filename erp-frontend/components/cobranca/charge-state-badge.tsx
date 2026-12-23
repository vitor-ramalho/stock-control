import { Badge } from '@/components/ui/badge';
import { chargeStateLabel } from '@/lib/labels';
import type { ChargeState } from '@/types/cobranca';

const CLS: Record<ChargeState, string> = {
  ativa: 'border-transparent bg-blue-100 text-blue-800',
  paga: 'border-transparent bg-green-600 text-white',
  cancelada: 'border-transparent bg-gray-200 text-gray-800',
  expirada: 'border-transparent bg-amber-100 text-amber-800',
};

export function ChargeStateBadge({ state }: { state: ChargeState }) {
  return <Badge className={CLS[state]}>{chargeStateLabel(state)}</Badge>;
}
