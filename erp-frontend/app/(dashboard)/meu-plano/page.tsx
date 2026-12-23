'use client';

import { MessageCircle } from 'lucide-react';
import { withAuth } from '@/components/auth/with-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageLoading } from '@/components/ui/loading-spinner';
import { ErrorState } from '@/components/ui/states';
import { useMyPlan } from '@/hooks/use-plan';
import { moduleLabel } from '@/lib/labels';
import { ACCESS_STATE_CLASS, ACCESS_STATE_LABEL, formatLocalDate, tenantPriceLabel, usageTone } from '@/lib/plan-format';
import { formatCurrency } from '@/lib/currency';
import { whatsappUrl } from '@/lib/whatsapp';
import { cn } from '@/lib/utils';

const BAR_CLASS = { ok: 'bg-primary', warn: 'bg-amber-500', full: 'bg-red-600' } as const;

function UsageBar({ label, used, max }: { label: string; used: number; max: number | null }) {
  const tone = max == null ? 'ok' : usageTone(used, max);
  const pct = max == null ? 0 : Math.min(100, max === 0 ? 100 : (used / max) * 100);
  return (
    <div className="space-y-1" data-tone={tone}>
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="font-medium">{max == null ? `${used} (ilimitado)` : `${used}/${max}`}</span>
      </div>
      {max != null && (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuenow={used}
          aria-valuemax={max}
          className="h-2 overflow-hidden rounded-full bg-gray-200"
        >
          <div className={cn('h-full', BAR_CLASS[tone])} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

function MeuPlanoPage() {
  const { data, isLoading, isError, refetch } = useMyPlan();
  if (isLoading) return <PageLoading />;
  if (isError || !data) return <ErrorState message="Falha ao carregar seu plano" retry={() => refetch()} />;

  const { plan, usage, limits, modules } = data;
  const url = whatsappUrl(
    data.salesWhatsapp,
    `Olá! Sou da empresa ${data.tenantName} (plano ${data.planName}) e quero fazer upgrade.`,
  );
  const timeLeft =
    data.state === 'trial' && data.daysLeft != null
      ? data.daysLeft <= 1 ? 'Último dia de teste' : `${data.daysLeft} dias de teste restantes`
      : data.state === 'grace' && data.graceDaysLeft != null
        ? `${data.graceDaysLeft} ${data.graceDaysLeft === 1 ? 'dia' : 'dias'} de carência para contratar`
        : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Meu plano</h1>
        <p className="text-muted-foreground">O que sua empresa contratou e quanto já usa</p>
      </div>

      {data.access === 'restrito' && (
        <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          Acesso restrito: você continua vendo todos os dados, mas novos cadastros estão bloqueados até reativar o plano.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Plano</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-2xl font-bold">{plan.name}</span>
              <Badge variant="outline" className={ACCESS_STATE_CLASS[data.state]}>
                {ACCESS_STATE_LABEL[data.state]}
              </Badge>
            </div>
            <p className="text-lg">{tenantPriceLabel(plan.monthlyPriceCents)}</p>
            {plan.annualPriceCents != null && plan.annualPriceCents > 0 && (
              <p className="text-sm text-muted-foreground">ou {formatCurrency(plan.annualPriceCents / 100)}/ano</p>
            )}
            {plan.description && <p className="text-sm text-muted-foreground">{plan.description}</p>}
            {timeLeft && <p className="text-sm font-medium">{timeLeft}</p>}
            {data.trialEndsAt && (
              <p className="text-xs text-muted-foreground">Teste até {formatLocalDate(data.trialEndsAt)}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Módulos</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <p className="mb-1 text-xs uppercase text-muted-foreground">No plano</p>
              <div className="flex flex-wrap gap-1">
                {modules.plano.length === 0 && <span className="text-sm text-muted-foreground">Nenhum</span>}
                {modules.plano.map((m) => (
                  <Badge key={m} variant="secondary">{moduleLabel(m)}</Badge>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1 text-xs uppercase text-muted-foreground">Adicionais</p>
              <div className="flex flex-wrap gap-1">
                {modules.adicionais.length === 0 && <span className="text-sm text-muted-foreground">Nenhum</span>}
                {modules.adicionais.map((m) => (
                  <Badge key={m} variant="outline">{moduleLabel(m)}</Badge>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Limites</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <UsageBar label="Usuários" used={usage.users} max={limits.maxUsers} />
            <UsageBar label="Caixas abertos" used={usage.openCashRegisters} max={limits.maxOpenCashRegisters} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Uso fiscal do mês</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div className="flex justify-between"><span>NFC-e emitidas</span><span className="font-medium">{usage.nfceMonth}</span></div>
            <div className="flex justify-between"><span>NFS-e emitidas</span><span className="font-medium">{usage.nfseMonth}</span></div>
            <div className="flex justify-between"><span>Estabelecimentos</span><span className="font-medium">{usage.establishments}</span></div>
            <p className="pt-2 text-xs text-muted-foreground">Somente acompanhamento: nunca bloqueia uma emissão.</p>
          </CardContent>
        </Card>
      </div>

      <div className="flex items-center gap-3">
        {url ? (
          <Button asChild>
            <a href={url} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="mr-2 h-4 w-4" />
              Quero fazer upgrade
            </a>
          </Button>
        ) : (
          <p className="text-sm font-medium">Fale com a softV para fazer upgrade.</p>
        )}
      </div>
    </div>
  );
}

export default withAuth(MeuPlanoPage, ['admin']);
