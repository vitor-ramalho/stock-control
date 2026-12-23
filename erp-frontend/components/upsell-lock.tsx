'use client';

import { Lock, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageLoading } from '@/components/ui/loading-spinner';
import { useAccess } from '@/hooks/use-plan';
import { moduleLabel, type ModuleKey } from '@/lib/labels';
import { MODULE_BENEFITS } from '@/lib/module-benefits';
import { whatsappUrl } from '@/lib/whatsapp';

/** Locked-module screen: names the plan that includes it and leads to WhatsApp (PRD AC26). */
export function UpsellLock({ module }: { module: ModuleKey }) {
  const { data, isLoading } = useAccess();
  if (isLoading) return <PageLoading />;

  const label = moduleLabel(module);
  const suggestion = data?.suggestions?.[module] ?? null;
  const message = suggestion
    ? `Olá! Sou da empresa ${data?.tenantName} (plano ${data?.planName}) e quero o plano ${suggestion.name} para usar ${label}.`
    : `Olá! Sou da empresa ${data?.tenantName ?? ''} e quero ativar o módulo ${label}.`;
  const url = whatsappUrl(data?.salesWhatsapp, message);

  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center" data-testid="upsell-lock">
      <Lock className="mb-4 h-12 w-12 text-muted-foreground" />
      <h3 className="mb-2 text-lg font-semibold">
        {suggestion ? (
          <>
            {label} está disponível no plano <strong>{suggestion.name}</strong>
          </>
        ) : (
          `${label} não está no seu plano`
        )}
      </h3>
      <ul className="mb-6 max-w-md space-y-1 text-sm text-muted-foreground">
        {MODULE_BENEFITS[module].map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
      {url ? (
        <Button asChild>
          <a href={url} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="mr-2 h-4 w-4" />
            Falar com a softV
          </a>
        </Button>
      ) : (
        <p className="text-sm font-medium">{suggestion ? 'Fale com a softV para contratar.' : 'Fale com a softV para ativar.'}</p>
      )}
    </div>
  );
}
