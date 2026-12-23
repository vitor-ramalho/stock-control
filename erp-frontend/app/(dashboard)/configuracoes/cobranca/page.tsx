'use client';

import { useState } from 'react';
import { QrCode } from 'lucide-react';
import { withAuth } from '@/components/auth/with-auth';
import { withModule } from '@/components/module-gate';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageLoading } from '@/components/ui/loading-spinner';
import { ErrorState } from '@/components/ui/states';
import { chargeFieldErrors, useChargeSettings, useSaveChargeSettings } from '@/hooks/use-charges';
import { usePermissions } from '@/hooks/use-permissions';
import { PIX_KEY_TYPE_LABELS, REMINDER_KIND_LABELS } from '@/lib/labels';
import type { ChargeSettings, PixKeyType, ReminderKind } from '@/types/cobranca';
import { toast } from 'sonner';

// Mirrors the backend defaults (reminders.ts).
const DEFAULT_TEMPLATES: Record<ReminderKind, string> = {
  antes: 'Olá {nome}, a cobrança de {valor} vence em {vencimento}. Pague por PIX aqui: {link}',
  hoje: 'Olá {nome}, a cobrança de {valor} vence hoje ({vencimento}). Pague por PIX aqui: {link}',
  atraso: 'Olá {nome}, a cobrança de {valor} venceu em {vencimento}. Pague por PIX aqui: {link}',
};

const KINDS: ReminderKind[] = ['antes', 'hoje', 'atraso'];

interface FormState {
  pixKeyType: PixKeyType;
  pixKey: string;
  merchantName: string;
  merchantCity: string;
  templates: Record<ReminderKind, string>;
  offsets: string;
  feesEnabled: boolean;
  finePct: string;
  interestPctMonth: string;
}

const EMPTY: FormState = {
  pixKeyType: 'cnpj',
  pixKey: '',
  merchantName: '',
  merchantCity: '',
  templates: DEFAULT_TEMPLATES,
  offsets: '-3, 0, 3, 7',
  feesEnabled: false,
  finePct: '2',
  interestPctMonth: '1',
};

const fromSettings = (s: ChargeSettings): FormState => ({
  pixKeyType: s.pixKeyType,
  pixKey: s.pixKey,
  merchantName: s.merchantName,
  merchantCity: s.merchantCity,
  templates: s.templates,
  offsets: s.reminderOffsets.join(', '),
  feesEnabled: s.feesEnabled,
  finePct: String(s.finePct),
  interestPctMonth: String(s.interestPctMonth),
});

const parseOffsets = (raw: string): number[] =>
  raw
    .split(/[,\s;]+/)
    .filter(Boolean)
    .map(Number);

/** Client-side checks that mirror the backend limits; the server stays authoritative. */
function validate(f: FormState): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.pixKey.trim()) e.pixKey = 'Informe a chave PIX';
  if (!f.merchantName.trim()) e.merchantName = 'Informe o nome do recebedor';
  if (!f.merchantCity.trim()) e.merchantCity = 'Informe a cidade';
  const offsets = parseOffsets(f.offsets);
  if (offsets.length < 1 || offsets.length > 8 || offsets.some((n) => !Number.isInteger(n) || n < -30 || n > 60))
    e.reminderOffsets = 'Use de 1 a 8 dias inteiros entre -30 e 60, separados por vírgula';
  const fine = Number(f.finePct);
  if (!(fine >= 0 && fine <= 2)) e.finePct = 'A multa vai de 0 a 2%';
  const interest = Number(f.interestPctMonth);
  if (!(interest >= 0 && interest <= 1)) e.interestPctMonth = 'Os juros vão de 0 a 1% ao mês (limite legal)';
  return e;
}

function FieldError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

function SettingsForm({ initial, configured }: { initial: FormState; configured: boolean }) {
  const { canManageUsers: isAdmin } = usePermissions();
  const save = useSaveChargeSettings();
  const [form, setForm] = useState<FormState>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const local = validate(form);
    setErrors(local);
    if (Object.keys(local).length > 0) return;
    save.mutate(
      {
        pixKeyType: form.pixKeyType,
        pixKey: form.pixKey.trim(),
        merchantName: form.merchantName.trim(),
        merchantCity: form.merchantCity.trim(),
        templates: form.templates,
        reminderOffsets: parseOffsets(form.offsets),
        feesEnabled: form.feesEnabled,
        finePct: Number(form.finePct),
        interestPctMonth: Number(form.interestPctMonth),
      },
      {
        onError: (e) => {
          const fields = chargeFieldErrors(e);
          setErrors(fields);
          if (Object.keys(fields).length === 0) toast.error('Falha ao salvar configurações');
        },
      },
    );
  };

  return (
    <form onSubmit={submit} className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Configurações de cobrança</h1>
        <p className="text-muted-foreground">Chave PIX, lembretes e multa/juros</p>
      </div>

      {!configured && (
        <Alert>
          <QrCode className="h-4 w-4" />
          <AlertDescription>
            Cadastre sua chave PIX para gerar QR Code e link de pagamento nas contas a receber.
          </AlertDescription>
        </Alert>
      )}
      {!isAdmin && (
        <Alert>
          <AlertDescription>Somente administradores podem alterar estas configurações.</AlertDescription>
        </Alert>
      )}

      <fieldset disabled={!isAdmin || save.isPending} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Recebimento por PIX</CardTitle>
            <CardDescription>O dinheiro cai direto na sua conta; o softV não intermedia.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="pixKeyType">Tipo da chave</Label>
              <select
                id="pixKeyType"
                className="border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                value={form.pixKeyType}
                onChange={(e) => set('pixKeyType', e.target.value as PixKeyType)}
              >
                {(Object.keys(PIX_KEY_TYPE_LABELS) as PixKeyType[]).map((k) => (
                  <option key={k} value={k}>
                    {PIX_KEY_TYPE_LABELS[k]}
                  </option>
                ))}
              </select>
              <FieldError message={errors.pixKeyType} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pixKey">Chave PIX</Label>
              <Input id="pixKey" value={form.pixKey} onChange={(e) => set('pixKey', e.target.value)} aria-invalid={!!errors.pixKey} />
              <FieldError message={errors.pixKey} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="merchantName">Nome do recebedor (até 25)</Label>
              <Input id="merchantName" maxLength={25} value={form.merchantName} onChange={(e) => set('merchantName', e.target.value)} aria-invalid={!!errors.merchantName} />
              <FieldError message={errors.merchantName} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="merchantCity">Cidade (até 15)</Label>
              <Input id="merchantCity" maxLength={15} value={form.merchantCity} onChange={(e) => set('merchantCity', e.target.value)} aria-invalid={!!errors.merchantCity} />
              <FieldError message={errors.merchantCity} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Lembretes</CardTitle>
            <CardDescription>
              Dias em relação ao vencimento (-3 = 3 dias antes, 0 = no dia, 7 = 7 dias depois). Use {'{nome}'}, {'{valor}'},{' '}
              {'{vencimento}'} e {'{link}'} nas mensagens.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="offsets">Dias dos lembretes</Label>
              <Input id="offsets" value={form.offsets} onChange={(e) => set('offsets', e.target.value)} aria-invalid={!!errors.reminderOffsets} />
              <FieldError message={errors.reminderOffsets} />
            </div>
            {KINDS.map((k) => (
              <div key={k} className="space-y-2">
                <Label htmlFor={`tpl-${k}`}>{REMINDER_KIND_LABELS[k]}</Label>
                <textarea
                  id={`tpl-${k}`}
                  rows={3}
                  className="border-input w-full rounded-md border bg-transparent px-3 py-2 text-sm"
                  value={form.templates[k]}
                  onChange={(e) => set('templates', { ...form.templates, [k]: e.target.value })}
                />
                <FieldError message={errors[`templates.${k}`] ?? errors.templates} />
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Multa e juros</CardTitle>
            <CardDescription>Cobrados sobre o saldo vencido. Multa de até 2%; juros simples por dia.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.feesEnabled} onChange={(e) => set('feesEnabled', e.target.checked)} />
              Cobrar multa e juros de títulos vencidos
            </label>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="finePct">Multa (%)</Label>
                <Input id="finePct" inputMode="decimal" value={form.finePct} onChange={(e) => set('finePct', e.target.value)} aria-invalid={!!errors.finePct} />
                <FieldError message={errors.finePct} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="interestPctMonth">Juros (% ao mês)</Label>
                <Input id="interestPctMonth" inputMode="decimal" value={form.interestPctMonth} onChange={(e) => set('interestPctMonth', e.target.value)} aria-invalid={!!errors.interestPctMonth} />
                <p className="text-sm text-muted-foreground">limite legal 1% a.m.</p>
                <FieldError message={errors.interestPctMonth} />
              </div>
            </div>
          </CardContent>
        </Card>
      </fieldset>

      {isAdmin && (
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Salvando...' : 'Salvar'}
        </Button>
      )}
    </form>
  );
}

function CobrancaSettingsPage() {
  const { data, isLoading, isError, refetch } = useChargeSettings();
  if (isLoading) return <PageLoading />;
  if (isError || !data) return <ErrorState title="Erro" message="Falha ao carregar configurações" retry={() => refetch()} />;
  const configured = 'pixKey' in data;
  return <SettingsForm initial={configured ? fromSettings(data) : EMPTY} configured={configured} />;
}

export default withAuth(withModule(CobrancaSettingsPage, 'cobranca'));