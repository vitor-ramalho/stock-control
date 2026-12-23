'use client';

import { useState } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CurrencyInput } from '@/components/ui/currency-input';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { apiErrorMessage, useSavePlan, type ApiError } from '@/hooks/use-backoffice-plans';
import type { Plan } from '@/hooks/use-plan';
import { MODULE_INFO, MODULE_KEYS, moduleLabel, type ModuleKey } from '@/lib/labels';
import { MODULE_REQUIRES, missingDependencies } from '@/lib/module-benefits';

const slugify = (v: string) =>
  v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const limitToInput = (v: number | null | undefined) => (v == null ? '' : String(v));
const inputToLimit = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.floor(Number(v))));
const sameSet = (a: ReadonlySet<ModuleKey>, b: readonly ModuleKey[]) => a.size === b.length && b.every((m) => a.has(m));

/** Create (plan undefined) or edit a plan. Mount with a `key` so state resets per plan. */
export function PlanDrawer({ plan, open, onClose }: { plan?: Plan; open: boolean; onClose: () => void }) {
  const save = useSavePlan();
  const [name, setName] = useState(plan?.name ?? '');
  const [slug, setSlug] = useState(plan?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(!!plan);
  const [description, setDescription] = useState(plan?.description ?? '');
  const [monthly, setMonthly] = useState((plan?.monthlyPriceCents ?? 0) / 100);
  const [annual, setAnnual] = useState((plan?.annualPriceCents ?? 0) / 100);
  const [modules, setModules] = useState<Set<ModuleKey>>(new Set(plan?.modules ?? []));
  const [maxUsers, setMaxUsers] = useState(limitToInput(plan?.limits.maxUsers));
  const [maxRegisters, setMaxRegisters] = useState(limitToInput(plan?.limits.maxOpenCashRegisters));
  const [sortOrder, setSortOrder] = useState(String(plan?.sortOrder ?? 0));
  const [error, setError] = useState<string | null>(null);
  const [confirmAffects, setConfirmAffects] = useState(false);

  const missing = missingDependencies(modules);
  const affected = plan && plan.tenantsCount > 0 && !sameSet(modules, plan.modules) ? plan.tenantsCount : 0;
  const valid = name.trim() !== '' && slug.trim() !== '' && missing.length === 0;

  const toggle = (m: ModuleKey) => {
    setModules((prev) => {
      const next = new Set(prev);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });
  };

  const submit = () => {
    setError(null);
    save.mutate(
      {
        id: plan?.id,
        data: {
          name: name.trim(),
          ...(plan ? {} : { slug: slug.trim() }),
          description: description.trim(),
          monthlyPriceCents: Math.round(monthly * 100),
          annualPriceCents: annual > 0 ? Math.round(annual * 100) : null,
          modules: [...modules],
          limits: { maxUsers: inputToLimit(maxUsers), maxOpenCashRegisters: inputToLimit(maxRegisters) },
          sortOrder: Math.floor(Number(sortOrder)) || 0,
        },
      },
      {
        onSuccess: onClose,
        onError: (e) => {
          const d = (e as ApiError).response?.data;
          setError(
            d?.code === 'PLAN_SLUG_TAKEN'
              ? 'Já existe um plano com esse identificador (slug).'
              : d?.code === 'PLAN_DEPENDENCY_MISSING'
                ? `Faltam módulos exigidos: ${(d.missing ?? []).map(moduleLabel).join(', ')}`
                : apiErrorMessage(e, 'Falha ao salvar plano'),
          );
        },
      },
    );
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{plan ? `Editar plano: ${plan.name}` : 'Novo plano'}</SheetTitle>
          <SheetDescription>Módulos, limites e preços. Os preços ficam só no sistema, nunca no código.</SheetDescription>
        </SheetHeader>

        <div className="space-y-4 px-4 pb-6">
          <div className="space-y-2">
            <Label htmlFor="plan-name">Nome</Label>
            <Input
              id="plan-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="plan-slug">Identificador (slug)</Label>
            <Input
              id="plan-slug"
              value={slug}
              disabled={!!plan}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(slugify(e.target.value));
              }}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="plan-desc">Descrição</Label>
            <Input id="plan-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="plan-monthly">Mensal</Label>
              <CurrencyInput id="plan-monthly" value={monthly} onValueChange={setMonthly} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="plan-annual">Anual (opcional)</Label>
              <CurrencyInput id="plan-annual" value={annual} onValueChange={setAnnual} />
            </div>
          </div>
          {monthly === 0 && <p className="text-xs text-muted-foreground">R$ 0,00 aparece como &quot;Sob consulta&quot; para o cliente.</p>}

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Módulos</legend>
            {MODULE_KEYS.map((m) => {
              const need = (MODULE_REQUIRES[m] ?? []).filter((d) => !modules.has(d));
              return (
                <label key={m} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={modules.has(m)} onChange={() => toggle(m)} />
                  <span>
                    <span className="font-medium">{MODULE_INFO[m].label}</span>
                    {modules.has(m) && need.length > 0 && (
                      <span className="block text-xs text-amber-700">Requer: {need.map(moduleLabel).join(', ')}</span>
                    )}
                  </span>
                </label>
              );
            })}
            {missing.length > 0 && (
              <p role="alert" className="text-xs text-amber-700">
                Marque também: {missing.map(moduleLabel).join(', ')}
              </p>
            )}
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="plan-max-users">Máx. usuários</Label>
              <Input id="plan-max-users" type="number" min={0} placeholder="Ilimitado" value={maxUsers} onChange={(e) => setMaxUsers(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="plan-max-reg">Máx. caixas abertos</Label>
              <Input id="plan-max-reg" type="number" min={0} placeholder="Ilimitado" value={maxRegisters} onChange={(e) => setMaxRegisters(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="plan-sort">Ordem</Label>
            <Input id="plan-sort" type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
          </div>

          {error && (
            <p role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-sm text-red-900">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
            <Button disabled={!valid || save.isPending} onClick={() => (affected ? setConfirmAffects(true) : submit())}>
              {save.isPending ? 'Salvando...' : 'Salvar'}
            </Button>
          </div>
        </div>

        <ConfirmDialog
          open={confirmAffects}
          onOpenChange={setConfirmAffects}
          onConfirm={submit}
          title={`Afeta ${affected} ${affected === 1 ? 'tenant' : 'tenants'}`}
          description={`Mudar os módulos deste plano altera o acesso de ${affected} ${affected === 1 ? 'empresa' : 'empresas'} em até 30 segundos. Nenhum dado é apagado.`}
          confirmText="Salvar mesmo assim"
        />
      </SheetContent>
    </Sheet>
  );
}
