import { Badge } from '@/components/ui/badge';
import {
  serviceOrderOriginLabel,
  serviceOrderStatusLabel,
  type ServiceOrderOrigin,
  type ServiceOrderStatus,
} from '@/lib/labels';

const STATUS_CLASS: Record<ServiceOrderStatus, string> = {
  aberta: 'border-transparent bg-blue-100 text-blue-800',
  em_andamento: 'border-transparent bg-amber-100 text-amber-800',
  concluida: 'border-transparent bg-emerald-100 text-emerald-800',
  faturada: 'border-transparent bg-green-600 text-white',
  cancelada: 'border-transparent bg-red-100 text-red-800',
};

export function OrderStatusBadge({ status }: { status: ServiceOrderStatus }) {
  return <Badge className={STATUS_CLASS[status]}>{serviceOrderStatusLabel(status)}</Badge>;
}

export function OrderOriginBadge({ origin }: { origin: ServiceOrderOrigin }) {
  return <Badge variant="outline">{serviceOrderOriginLabel(origin)}</Badge>;
}
