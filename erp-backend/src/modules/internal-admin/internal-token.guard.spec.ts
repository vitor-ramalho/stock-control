import {
  BadRequestException,
  ExecutionContext,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  InternalAdminRequest,
  InternalTokenGuard,
} from './internal-token.guard';

const TOKEN = 'a'.repeat(64);

function run(
  env: string | undefined,
  headers: InternalAdminRequest['headers'],
) {
  const guard = new InternalTokenGuard({
    get: () => env,
  } as unknown as ConfigService);
  const req: InternalAdminRequest = { headers };
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { result: () => guard.canActivate(ctx), req };
}

const ok = {
  authorization: `Bearer ${TOKEN}`,
  'x-admin-actor': 'Ana@softv.cloud',
};

describe('InternalTokenGuard', () => {
  it('accepts the right token and stores the actor (lowercased)', () => {
    const { result, req } = run(TOKEN, ok);
    expect(result()).toBe(true);
    expect(req.adminActor).toBe('ana@softv.cloud');
  });

  it.each([undefined, '', '   ', 'short-token'])(
    'env %p → 503 even with a token',
    (env) => {
      const { result } = run(env, {
        ...ok,
        authorization: `Bearer ${env ?? ''}`,
      });
      expect(result).toThrow(ServiceUnavailableException);
    },
  );

  it.each([
    ['no header', {}],
    ['no Bearer', { authorization: TOKEN }],
    ['wrong token same length', { authorization: `Bearer ${'b'.repeat(64)}` }],
    ['different length', { authorization: `Bearer ${TOKEN}x` }],
    ['empty bearer', { authorization: 'Bearer ' }],
  ])('%s → 401', (_, auth) => {
    const { result } = run(TOKEN, {
      'x-admin-actor': 'ana@softv.cloud',
      ...auth,
    });
    expect(result).toThrow(UnauthorizedException);
  });

  it.each([
    ['missing', undefined],
    ['not an e-mail', 'ana'],
    ['too long', `${'a'.repeat(250)}@x.co`],
  ])('actor %s → 400', (_, actor) => {
    const { result } = run(TOKEN, {
      authorization: `Bearer ${TOKEN}`,
      'x-admin-actor': actor,
    });
    expect(result).toThrow(BadRequestException);
  });

  it('checks the token before the actor (no actor hint to strangers)', () => {
    const { result } = run(TOKEN, { authorization: 'Bearer nope' });
    expect(result).toThrow(UnauthorizedException);
  });
});
