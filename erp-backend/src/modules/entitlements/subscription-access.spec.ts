import { localDay } from '../recurrence/recurrence-schedule';
import { subscriptionAccess } from './subscription-access';

const trial = (trialEndsAt: string | null) => ({
  status: 'trial' as const,
  trialEndsAt,
});

describe('subscriptionAccess', () => {
  it('AC17: 14-day trial ends 2027-01-23; last day, then grace', () => {
    expect(subscriptionAccess(trial('2027-01-23'), '2027-01-23')).toMatchObject(
      {
        state: 'trial',
        daysLeft: 1,
      },
    );
    expect(subscriptionAccess(trial('2027-01-23'), '2027-01-24')).toMatchObject(
      {
        state: 'grace',
        access: 'full',
        graceDaysLeft: 7,
      },
    );
  });

  it('UTC clock 02:30Z on the 24th is still the 23rd in Sao Paulo', () => {
    const today = localDay(new Date('2027-01-24T02:30:00Z')).date;
    expect(today).toBe('2027-01-23');
    expect(subscriptionAccess(trial('2027-01-23'), today).state).toBe('trial');
  });

  it('grace day 7 has 1 day left; day 8 is restrito', () => {
    expect(subscriptionAccess(trial('2027-01-23'), '2027-01-30')).toMatchObject(
      {
        state: 'grace',
        graceDaysLeft: 1,
      },
    );
    expect(subscriptionAccess(trial('2027-01-23'), '2027-01-31')).toMatchObject(
      {
        state: 'trial_expired',
        access: 'restrito',
      },
    );
  });

  it('counts across month boundaries', () => {
    expect(subscriptionAccess(trial('2027-02-02'), '2027-01-30').daysLeft).toBe(
      4,
    );
  });

  it('null trialEndsAt is trial with full access', () => {
    expect(subscriptionAccess(trial(null), '2027-01-01')).toMatchObject({
      state: 'trial',
      access: 'full',
      daysLeft: null,
    });
  });

  it('cancelado restrito; ativo and inadimplente full', () => {
    const d = '2027-01-01';
    expect(
      subscriptionAccess({ status: 'cancelado', trialEndsAt: null }, d).access,
    ).toBe('restrito');
    expect(
      subscriptionAccess({ status: 'ativo', trialEndsAt: null }, d).access,
    ).toBe('full');
    expect(
      subscriptionAccess({ status: 'inadimplente', trialEndsAt: null }, d),
    ).toMatchObject({
      state: 'inadimplente',
      access: 'full',
    });
  });
});
