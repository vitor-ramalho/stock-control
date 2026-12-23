export type SubStatus = 'trial' | 'ativo' | 'inadimplente' | 'cancelado';
export type AccessState =
  | 'trial'
  | 'grace'
  | 'trial_expired'
  | 'ativo'
  | 'inadimplente'
  | 'cancelado';

export interface SubscriptionAccess {
  state: AccessState;
  access: 'full' | 'restrito';
  daysLeft: number | null;
  graceDaysLeft: number | null;
}

export const GRACE_DAYS = 7;

/** Whole days between two YYYY-MM-DD strings (zone-free). */
function dayDiff(from: string, to: string): number {
  const ms = (d: string) =>
    Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((ms(to) - ms(from)) / 86_400_000);
}

/** `today` is the America/Sao_Paulo date (recurrence-schedule#localDay). Computed on read, no cron. */
export function subscriptionAccess(
  sub: { status: SubStatus; trialEndsAt: string | null },
  today: string,
): SubscriptionAccess {
  const none = { daysLeft: null, graceDaysLeft: null };
  switch (sub.status) {
    case 'ativo':
      return { state: 'ativo', access: 'full', ...none };
    case 'inadimplente':
      return { state: 'inadimplente', access: 'full', ...none };
    case 'cancelado':
      return { state: 'cancelado', access: 'restrito', ...none };
    case 'trial': {
      if (!sub.trialEndsAt) return { state: 'trial', access: 'full', ...none };
      const left = dayDiff(today, sub.trialEndsAt) + 1;
      if (left >= 1)
        return {
          state: 'trial',
          access: 'full',
          daysLeft: left,
          graceDaysLeft: null,
        };
      const expired = dayDiff(sub.trialEndsAt, today);
      if (expired <= GRACE_DAYS)
        return {
          state: 'grace',
          access: 'full',
          daysLeft: null,
          graceDaysLeft: GRACE_DAYS + 1 - expired,
        };
      return { state: 'trial_expired', access: 'restrito', ...none };
    }
  }
}
