'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { useAccess, type MeAccess } from '@/hooks/use-plan';
import { whatsappUrl } from '@/lib/whatsapp';
import { cn } from '@/lib/utils';

type Tone = 'info' | 'warning' | 'error';

const TONE_CLASS: Record<Tone, string> = {
  info: 'border-blue-200 bg-blue-50 text-blue-900',
  warning: 'border-amber-300 bg-amber-50 text-amber-900',
  error: 'border-red-300 bg-red-50 text-red-900',
};

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Copy per P6 of the PRD. null = no banner (ativo). */
export function bannerFor(a: MeAccess): { tone: Tone; text: string; dismissible: boolean } | null {
  switch (a.state) {
    case 'trial':
      if (a.daysLeft == null) return { tone: 'info', text: 'Teste grátis ativo.', dismissible: true };
      return {
        tone: 'info',
        text: a.daysLeft <= 1 ? 'Teste grátis: último dia' : `Teste grátis: ${a.daysLeft} dias restantes`,
        dismissible: true,
      };
    case 'grace':
      return {
        tone: 'warning',
        text: `Seu teste acabou. Restam ${plural(a.graceDaysLeft ?? 0, 'dia', 'dias')} para contratar.`,
        dismissible: false,
      };
    case 'trial_expired':
      return { tone: 'error', text: 'Teste encerrado. Seus dados estão salvos. Fale com a softV para reativar.', dismissible: false };
    case 'inadimplente':
      return { tone: 'warning', text: 'Pagamento pendente. Fale com a softV.', dismissible: false };
    case 'cancelado':
      return { tone: 'error', text: 'Assinatura cancelada. Seus dados estão salvos. Fale com a softV para reativar.', dismissible: false };
    default:
      return null;
  }
}

export function SubscriptionBanner() {
  const { data } = useAccess();
  const [dismissed, setDismissed] = useState(false);
  if (!data) return null; // loading/error: stay silent, the server enforces anyway
  const banner = bannerFor(data);
  if (!banner || (banner.dismissible && dismissed)) return null;

  const url = whatsappUrl(
    data.salesWhatsapp,
    `Olá! Sou da empresa ${data.tenantName} (plano ${data.planName}) e quero contratar/ativar o softV.`,
  );

  return (
    <div
      role="status"
      data-state={data.state}
      className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-4 py-2 text-sm md:px-8', TONE_CLASS[banner.tone])}
    >
      <span className="font-medium">{banner.text}</span>
      <span className="flex items-center gap-3">
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
            Falar com a softV
          </a>
        )}
        {banner.dismissible && (
          <button type="button" aria-label="Dispensar aviso" onClick={() => setDismissed(true)}>
            <X className="h-4 w-4" />
          </button>
        )}
      </span>
    </div>
  );
}
