import { localDay } from '../recurrence/recurrence-schedule';

export type ReminderKind = 'antes' | 'hoje' | 'atraso';
export type ReminderTemplates = Record<ReminderKind, string>;

export const DEFAULT_REMINDER_OFFSETS = [-3, 0, 3, 7];
export const DEFAULT_TEMPLATES: ReminderTemplates = {
  antes:
    'Olá {nome}, a cobrança de {valor} vence em {vencimento}. Pague por PIX aqui: {link}',
  hoje: 'Olá {nome}, a cobrança de {valor} vence hoje ({vencimento}). Pague por PIX aqui: {link}',
  atraso:
    'Olá {nome}, a cobrança de {valor} venceu em {vencimento}. Pague por PIX aqui: {link}',
};

const dayNumber = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`) / 86_400_000;

/** today − dueDate in whole days (YYYY-MM-DD strings); D-3 → −3. */
export function offsetFor(dueDate: string, now: Date): number {
  return dayNumber(localDay(now).date) - dayNumber(dueDate);
}

export function reminderKind(offset: number): ReminderKind {
  return offset < 0 ? 'antes' : offset === 0 ? 'hoje' : 'atraso';
}

/** Due-date window to query so that exact offset hits are included. */
export function dueWindowFor(
  offsets: number[],
  now: Date,
): { dueFrom: string; dueTo: string } {
  const today = dayNumber(localDay(now).date);
  const iso = (n: number) =>
    new Date(n * 86_400_000).toISOString().slice(0, 10);
  return {
    dueFrom: iso(today - Math.max(...offsets)),
    dueTo: iso(today - Math.min(...offsets)),
  };
}

export function renderTemplate(
  tpl: string,
  v: { nome: string; valor: number; vencimento: string; link: string },
): string {
  const [y, m, d] = v.vencimento.split('-');
  const map: Record<string, string> = {
    nome: v.nome.trim().split(/\s+/)[0] ?? '',
    valor: v.valor.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }),
    vencimento: `${d}/${m}/${y}`,
    link: v.link,
  };
  return tpl.replace(
    /\{(nome|valor|vencimento|link)\}/g,
    (_, k: string) => map[k],
  );
}

/** Digits with country code 55, or null when it cannot be a BR phone. */
export function normalizePhone(raw: string | null | undefined): string | null {
  const d = (raw ?? '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d;
  return null;
}

export function buildWaUrl(phone: string | null, text: string): string | null {
  const p = normalizePhone(phone);
  return p ? `https://wa.me/${p}?text=${encodeURIComponent(text)}` : null;
}
