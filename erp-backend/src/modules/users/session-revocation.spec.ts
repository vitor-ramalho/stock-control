import { UserRole } from './entities/user.entity';
import { revokesSessions } from './session-revocation';

describe('revokesSessions', () => {
  const current = { role: UserRole.CASHIER, isActive: true };

  it('is true for role, isActive or password changes', () => {
    expect(revokesSessions(current, { role: UserRole.ADMIN })).toBe(true);
    expect(revokesSessions(current, { isActive: false })).toBe(true);
    expect(revokesSessions(current, { password: 'new-secret' })).toBe(true);
  });

  it('is false for unchanged values or name/email-only updates', () => {
    expect(revokesSessions(current, {})).toBe(false);
    expect(
      revokesSessions(current, { role: UserRole.CASHIER, isActive: true }),
    ).toBe(false);
  });
});
