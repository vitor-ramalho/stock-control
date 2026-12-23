'use client';

import { useScaleStore } from '@/store/scale';
import { SIMULATOR_ENABLED } from '@/lib/scale/config';
import { Badge } from '@/components/ui/badge';

/** PDV header chip: conectada (green), desconectada (red), SIMULADOR (amber). Hidden when off/unsupported. */
export function ScaleStatusChip({ onClick }: { onClick: () => void }) {
  const status = useScaleStore((s) => s.status);
  const simulating = useScaleStore((s) => s.config.protocol === 'simulator') && SIMULATOR_ENABLED;

  const lost = status === 'disconnected' || status === 'no-port' || status === 'error-busy';
  if (!simulating && status !== 'connected' && !lost) return null;

  return (
    <button type="button" onClick={onClick} className="flex items-center gap-2" aria-label="Abrir configuração da balança">
      {simulating && <Badge className="border-transparent bg-amber-500 text-white">SIMULADOR</Badge>}
      {status === 'connected' && !simulating && (
        <Badge className="border-transparent bg-green-600 text-white">Balança: conectada</Badge>
      )}
      {lost && <Badge variant="destructive">Balança: desconectada</Badge>}
    </button>
  );
}
