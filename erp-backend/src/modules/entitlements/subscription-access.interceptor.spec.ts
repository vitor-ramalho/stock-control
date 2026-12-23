import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/entities/user.entity';
import { RestrictedAllowance } from './allow-when-restricted.decorator';
import { EntitlementsService } from './entitlements.service';
import { SubscriptionAccessInterceptor } from './subscription-access.interceptor';

const TITLE = '11111111-1111-4111-8111-111111111111';

function setup(opts: {
  access?: { state: string; access: 'full' | 'restrito' };
  allowance?: RestrictedAllowance;
  receivable?: boolean;
}) {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(opts.allowance),
  } as unknown as Reflector;
  const access = jest
    .fn()
    .mockResolvedValue(
      opts.access ?? { state: 'trial_expired', access: 'restrito' },
    );
  const query = jest.fn().mockResolvedValue(opts.receivable ? [{}] : []);
  const interceptor = new SubscriptionAccessInterceptor(
    reflector,
    { access } as unknown as EntitlementsService,
    { query } as unknown as DataSource,
  );
  const run = (req: object) => {
    const ctx = {
      getType: () => 'http',
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    const handle = jest.fn().mockReturnValue(of('ok'));
    return {
      handle,
      result: interceptor.intercept(ctx, { handle } as CallHandler),
    };
  };
  return { run, access, query };
}

const tenantUser = { tenantId: 't1', role: UserRole.ADMIN };
const post = (extra: object = {}) => ({
  method: 'POST',
  path: '/products',
  user: tenantUser,
  ...extra,
});

describe('SubscriptionAccessInterceptor', () => {
  it('lets GET through without even reading the subscription', async () => {
    const { run, access } = setup({});
    const { handle, result } = run({ method: 'GET', user: tenantUser });
    await result;
    expect(handle).toHaveBeenCalled();
    expect(access).not.toHaveBeenCalled();
  });

  it.each([
    ['trial_expired', 'trial_expired'],
    ['cancelado', 'cancelado'],
  ])('blocks a mutating request when restrito (%s)', async (state, reason) => {
    const { run } = setup({ access: { state, access: 'restrito' } });
    const { handle, result } = run(post());
    await expect(result).rejects.toThrow(ForbiddenException);
    await expect(result).rejects.toMatchObject({
      response: { code: 'SUBSCRIPTION_RESTRICTED', reason },
    });
    expect(handle).not.toHaveBeenCalled();
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    '%s is mutating',
    async (method) => {
      const { run } = setup({});
      await expect(run(post({ method })).result).rejects.toThrow(
        ForbiddenException,
      );
    },
  );

  it('passes when access is full (grace, ativo, inadimplente)', async () => {
    const { run } = setup({ access: { state: 'grace', access: 'full' } });
    const { handle, result } = run(post());
    await result;
    expect(handle).toHaveBeenCalled();
  });

  it('passes an allowlisted handler even when restrito', async () => {
    const { run } = setup({ allowance: 'always' });
    const { handle, result } = run(post({ path: '/cash/close' }));
    await result;
    expect(handle).toHaveBeenCalled();
  });

  it('receivable-title allowance passes only for a receivable title', async () => {
    const ok = setup({ allowance: 'receivable-title', receivable: true });
    await ok.run(post({ params: { id: TITLE } })).result;
    const no = setup({ allowance: 'receivable-title', receivable: false });
    await expect(
      no.run(post({ params: { id: TITLE } })).result,
    ).rejects.toThrow(ForbiddenException);
    const bad = setup({ allowance: 'receivable-title', receivable: true });
    await expect(
      bad.run(post({ params: { id: "x'; --" } })).result,
    ).rejects.toThrow(ForbiddenException);
    expect(bad.query).not.toHaveBeenCalled();
  });

  it.each([
    ['no user (login, refresh, API-key inbound)', post({ user: undefined })],
    [
      'superadmin',
      post({ user: { tenantId: 't1', role: UserRole.SUPERADMIN } }),
    ],
  ])('skips: %s', async (_name, req) => {
    const { run, access } = setup({});
    const { handle, result } = run(req);
    await result;
    expect(handle).toHaveBeenCalled();
    expect(access).not.toHaveBeenCalled();
  });

  it('has no path-based exemption: a tenant user on the real backoffice path is still restricted', async () => {
    const { run } = setup({});
    await expect(
      run(post({ path: '/api/backoffice/plans' })).result,
    ).rejects.toThrow(ForbiddenException);
  });

  describe('self-password allowance', () => {
    const patch = (id: string, body: unknown) =>
      post({
        method: 'PATCH',
        params: { id },
        body,
        user: { ...tenantUser, userId: 'me' },
      });

    it('passes only for the caller changing nothing but the password', async () => {
      const { run } = setup({ allowance: 'self-password' });
      await run(patch('me', { password: 'new-secret' })).result;
      for (const req of [
        patch('someone-else', { password: 'x' }),
        patch('me', { password: 'x', role: 'admin' }),
        patch('me', { isActive: true }),
        patch('me', undefined),
      ]) {
        await expect(run(req).result).rejects.toThrow(ForbiddenException);
      }
    });
  });
});
