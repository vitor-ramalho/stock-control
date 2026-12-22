import { isDue, localDay } from './recurrence-schedule';

describe('recurrence schedule', () => {
  it('uses the Sao Paulo calendar day, not UTC', () => {
    // 01:30 UTC on Mar 1 is still Feb 28 in São Paulo (UTC-3)
    expect(localDay(new Date('2026-03-01T01:30:00Z'))).toEqual({
      date: '2026-02-28',
      day: 28,
      competence: '2026-02',
    });
    expect(localDay(new Date('2026-03-01T03:00:00Z')).competence).toBe(
      '2026-03',
    );
  });

  it('handles month and year ends', () => {
    expect(localDay(new Date('2027-01-01T02:59:00Z')).competence).toBe(
      '2026-12',
    );
    expect(localDay(new Date('2028-02-29T12:00:00Z')).day).toBe(29);
  });

  const c = { billingDay: 28, startDate: '2026-01-10', endDate: null };
  it('billingDay boundaries', () => {
    expect(isDue(c, localDay(new Date('2026-02-27T12:00:00Z')))).toBe(false);
    expect(isDue(c, localDay(new Date('2026-02-28T12:00:00Z')))).toBe(true);
    expect(
      isDue(
        { ...c, billingDay: 1 },
        localDay(new Date('2026-02-01T12:00:00Z')),
      ),
    ).toBe(true);
  });

  it('respects start and end dates', () => {
    const t = localDay(new Date('2026-05-15T12:00:00Z'));
    expect(isDue({ ...c, billingDay: 1, startDate: '2026-05-16' }, t)).toBe(
      false,
    );
    expect(isDue({ ...c, billingDay: 1, endDate: '2026-05-14' }, t)).toBe(
      false,
    );
    expect(isDue({ ...c, billingDay: 1, endDate: '2026-05-15' }, t)).toBe(true);
  });
});
