import { BadRequestException } from '@nestjs/common';
import { LocalDay } from '../recurrence/recurrence-schedule';

export type ScheduleMode = 'parcelas' | 'repetir';

export interface Installment {
  dueDate: string; // YYYY-MM-DD
  amountCents: number;
  installmentNumber: number | null;
  installmentCount: number | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `date` + n months, anchored to the first date's day (never chained): 01-31 -> 02-28 -> 03-31. */
export function addMonthsClamped(date: string, n: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 + n;
  const year = y + Math.floor(m / 12);
  const month = (((m % 12) + 12) % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(Math.min(Number(date.slice(8, 10)), last))}`;
}

/** `date` + n days (calendar math in UTC, so no DST/timezone drift). */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * parcelas: each floor(total/N) cents, remainder on #1. repetir: N x the full amount.
 * Without a schedule: one title with no numbering.
 */
export function splitSchedule(
  totalCents: number,
  firstDueDate: string,
  schedule?: { mode: ScheduleMode; count: number },
): Installment[] {
  if (!schedule) {
    return [
      {
        dueDate: firstDueDate,
        amountCents: totalCents,
        installmentNumber: null,
        installmentCount: null,
      },
    ];
  }
  const { mode, count } = schedule;
  if (!Number.isInteger(count) || count < 2 || count > 60) {
    throw new BadRequestException('Número de parcelas deve ser de 2 a 60');
  }
  const base =
    mode === 'parcelas' ? Math.floor(totalCents / count) : totalCents;
  if (base < 1) {
    throw new BadRequestException(
      'Valor muito baixo para o número de parcelas',
    );
  }
  const remainder = mode === 'parcelas' ? totalCents - base * count : 0;
  return Array.from({ length: count }, (_, i) => ({
    dueDate: addMonthsClamped(firstDueDate, i),
    amountCents: i === 0 ? base + remainder : base,
    installmentNumber: i + 1,
    installmentCount: count,
  }));
}

/** Derived, never stored: open/partial and due before the local (Sao_Paulo) today. */
export function isOverdue(
  title: { status: string; dueDate: string },
  today: LocalDay,
): boolean {
  return (
    (title.status === 'aberto' || title.status === 'parcial') &&
    title.dueDate < today.date
  );
}
