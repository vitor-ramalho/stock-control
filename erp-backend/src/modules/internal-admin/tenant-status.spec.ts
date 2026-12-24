import { caixaTenantStatus } from './tenant-status';

describe('caixaTenantStatus', () => {
  it.each([
    [true, null, 'active'],
    [true, { status: 'cancelado', trialEndsAt: null }, 'active'],
    [false, null, 'pending'],
    [false, { status: 'trial', trialEndsAt: null }, 'pending'],
    [false, { status: 'trial', trialEndsAt: '2026-12-31' }, 'suspended'],
    [false, { status: 'ativo', trialEndsAt: null }, 'suspended'],
    [false, { status: 'inadimplente', trialEndsAt: null }, 'suspended'],
    [false, { status: 'cancelado', trialEndsAt: null }, 'suspended'],
  ] as const)('isActive=%s sub=%o → %s', (isActive, sub, expected) => {
    expect(caixaTenantStatus(isActive, sub)).toBe(expected);
  });
});
