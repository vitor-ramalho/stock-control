export interface LocalDay {
  date: string; // YYYY-MM-DD in America/Sao_Paulo
  day: number;
  competence: string; // YYYY-MM
}

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function localDay(now: Date): LocalDay {
  const date = fmt.format(now); // en-CA => YYYY-MM-DD
  return { date, day: Number(date.slice(8)), competence: date.slice(0, 7) };
}

export interface ScheduleWindow {
  billingDay: number;
  startDate: string;
  endDate: string | null;
}

/** Pure due check (ignores status and existing runs). billingDay is capped at 28 so every month has it. */
export function isDue(c: ScheduleWindow, today: LocalDay): boolean {
  return (
    today.day >= c.billingDay &&
    c.startDate <= today.date &&
    (!c.endDate || c.endDate >= today.date)
  );
}
