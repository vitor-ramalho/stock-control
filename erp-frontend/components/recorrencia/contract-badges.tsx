import { Badge } from '@/components/ui/badge';
import { contractStatusLabel, runStatusLabel, type ContractStatus, type RunStatus } from '@/lib/labels';

const CONTRACT_CLASS: Record<ContractStatus, string> = {
  ativo: 'border-transparent bg-emerald-100 text-emerald-800',
  pausado: 'border-transparent bg-amber-100 text-amber-800',
  encerrado: 'border-transparent bg-gray-200 text-gray-800',
};

const RUN_CLASS: Record<RunStatus, string> = {
  generated: 'border-transparent bg-blue-100 text-blue-800',
  billed: 'border-transparent bg-green-600 text-white',
  nfse_requested: 'border-transparent bg-emerald-100 text-emerald-800',
  failed: 'border-transparent bg-red-100 text-red-800',
};

export function ContractStatusBadge({ status }: { status: ContractStatus }) {
  return <Badge className={CONTRACT_CLASS[status]}>{contractStatusLabel(status)}</Badge>;
}

export function RunStatusBadge({ status }: { status: RunStatus }) {
  return <Badge className={RUN_CLASS[status]}>{runStatusLabel(status)}</Badge>;
}
