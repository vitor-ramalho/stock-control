'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageLoading } from '@/components/ui/loading-spinner';
import { ErrorState } from '@/components/ui/states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  useBackofficeSubscription,
  useSaveSubscription,
  type LimitWarning,
  type TenantSubscription,
} from '@/hooks/use-backoffice';
import { useBackofficePlans } from '@/hooks/use-backoffice-plans';
import type { SubStatus } from '@/hooks/use-plan';
import { ACCESS_STATE_CLASS, ACCESS_STATE_LABEL } from '@/lib/plan-format';

const STATUS_OPTIONS: [SubStatus, string][] = [
  ['trial', 'Teste (trial)'],
  ['ativo', 'Ativo'],
  ['inadimplente', 'Inadimplente'],
  ['cancelado', 'Cancelado'],
];

const LIMIT_LABEL = { maxUsers: 'usuários', maxOpenCashRegisters: 'caixas abertos' } as const;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const localToday = () => {
  const n = new Date();
  return isoDay(new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())));
};

/** "+7 dias": extends from the later of the current end and today, so an expired trial really reopens. */
export function addSevenDays(trialEndsAt: string | null, today = localToday()): string {
  const base = trialEndsAt && trialEndsAt > today ? trialEndsAt : today;
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7);
  return isoDay(d);
}

function accessText(s: TenantSubscription): string | null {
  const { state, daysLeft, graceDaysLeft } = s.access;
  if (state === 'trial' && daysLeft != null) return daysLeft <= 1 ? 'último dia de teste' : `${daysLeft} dias restantes`;
  if (state === 'grace' && graceDaysLeft != null) return `${graceDaysLeft} dias de carência`;
  return null;
}

function SubscriptionForm({ sub, tenantId }: { sub: TenantSubscription; tenantId: string }) {
  const { data: plans = [] } = useBackofficePlans();
  const save = useSaveSubscription(tenantId);
  const [planId, setPlanId] = useState(sub.planId);
  const [status, setStatus] = useState<SubStatus>(sub.status);
  const [trialEndsAt, setTrialEndsAt] = useState(sub.trialEndsAt ?? '');
  const [billingDay, setBillingDay] = useState(sub.billingDay == null ? '' : String(sub.billingDay));
  const [notes, setNotes] = useState(sub.notes ?? '');
  const [warnings, setWarnings] = useState<LimitWarning[]>([]);

  // Active plans only, plus the current one when it was deactivated.
  const options = plans.filter((p) => p.isActive || p.id === sub.planId);
  if (!options.some((p) => p.id === sub.planId)) options.push({ ...sub.plan, tenantsCount: 0 } as (typeof options)[number]);

  const day = billingDay.trim() === '' ? null : Number(billingDay);
  const dayInvalid = day != null && (!Number.isInteger(day) || day < 1 || day > 28);
  const accessInfo = accessText(sub);

  const submit = () =>
    save.mutate(
      { planId, status, trialEndsAt: trialEndsAt || null, billingDay: day, notes: notes.trim() || null },
      { onSuccess: (r) => setWarnings(r.warnings ?? []) },
    );

  return (
    <section className="space-y-4 rounded-lg border p-4" aria-label="Assinatura" data-testid="subscription-panel">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Assinatura</h3>
        <span className="flex items-center gap-2">
          {accessInfo && <span className="text-xs text-muted-foreground">{accessInfo}</span>}
          <Badge variant="outline" className={ACCESS_STATE_CLASS[sub.access.state]} data-testid="access-badge">
            {ACCESS_STATE_LABEL[sub.access.state]}
          </Badge>
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="sub-plan">Plano</Label>
          <Select value={planId} onValueChange={setPlanId}>
            <SelectTrigger id="sub-plan"><SelectValue /></SelectTrigger>
            <SelectContent>
              {options.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.name}{p.isActive ? '' : ' (inativo)'}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="sub-status">Status</Label>
          <Select value={status} onValueChange={(v) => setStatus(v as SubStatus)}>
            <SelectTrigger id="sub-status"><SelectValue /></SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map(([v, l]) => (
                <SelectItem key={v} value={v}>{l}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="sub-trial">Fim do teste</Label>
          <div className="flex gap-2">
            <Input id="sub-trial" type="date" value={trialEndsAt} onChange={(e) => setTrialEndsAt(e.target.value)} />
            <Button type="button" variant="outline" size="sm" onClick={() => setTrialEndsAt(addSevenDays(trialEndsAt || null))}>
              +7 dias
            </Button>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="sub-day">Dia de cobrança (1–28)</Label>
          <Input id="sub-day" type="number" min={1} max={28} value={billingDay} onChange={(e) => setBillingDay(e.target.value)} aria-invalid={dayInvalid} />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="sub-notes">Observações (ex.: valor combinado, add-ons)</Label>
        <Input id="sub-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>

      <p className="text-xs text-muted-foreground">
        Uso: usuários {sub.usage.users}/{sub.limits.maxUsers ?? '∞'} · caixas abertos {sub.usage.openCashRegisters}/{sub.limits.maxOpenCashRegisters ?? '∞'}
      </p>

      {warnings.length > 0 && (
        <ul role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          {warnings.map((w) => (
            <li key={w.limit}>
              Acima do novo limite: {w.current} {LIMIT_LABEL[w.limit]} (máx. {w.max}). Quem já existe continua; novos ficam bloqueados.
            </li>
          ))}
        </ul>
      )}

      <div className="flex justify-end">
        <Button onClick={submit} disabled={save.isPending || dayInvalid}>
          {save.isPending ? 'Salvando...' : 'Salvar assinatura'}
        </Button>
      </div>
    </section>
  );
}

export function TenantSubscriptionPanel({ tenantId }: { tenantId: string }) {
  const { data, isLoading, isError, refetch } = useBackofficeSubscription(tenantId);
  if (isLoading) return <PageLoading />;
  if (isError || !data) return <ErrorState message="Falha ao carregar assinatura" retry={() => refetch()} />;
  return <SubscriptionForm key={data.updatedAt} sub={data} tenantId={tenantId} />;
}
