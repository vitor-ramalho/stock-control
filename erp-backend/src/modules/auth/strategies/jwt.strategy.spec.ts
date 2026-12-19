import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthService } from '../auth.service';
import { JwtStrategy } from './jwt.strategy';
import { User, UserRole } from '../../users/entities/user.entity';
import { JwtPayload } from '../../../common/interfaces/jwt-payload.interface';

describe('JwtStrategy', () => {
  const assertActiveSession = jest.fn();
  const strategy = new JwtStrategy(
    { getOrThrow: () => 'secret' } as unknown as ConfigService,
    { assertActiveSession } as unknown as AuthService,
  );
  const payload: JwtPayload = {
    sub: 'user-1',
    email: 'a@b.co',
    role: UserRole.SUPERADMIN,
    tenantId: 'tenant-1',
    typ: 'access',
    tv: 0,
  };

  it('returns the DB role, not the payload role', async () => {
    assertActiveSession.mockResolvedValue({
      id: 'user-1',
      tenantId: 'tenant-1',
      role: UserRole.CASHIER,
    } as User);

    await expect(strategy.validate(payload)).resolves.toEqual({
      userId: 'user-1',
      email: 'a@b.co',
      role: UserRole.CASHIER,
      tenantId: 'tenant-1',
    });
    expect(assertActiveSession).toHaveBeenCalledWith(payload, 'access');
  });

  it('propagates 401 from the session check', async () => {
    assertActiveSession.mockRejectedValue(new UnauthorizedException());
    await expect(
      strategy.validate({ ...payload, typ: 'refresh' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
