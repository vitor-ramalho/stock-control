import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { resolveTenantId } from './tenant-id.decorator';

const ctxFor = (request: object) =>
  ({
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

describe('resolveTenantId', () => {
  it('returns the JWT user tenantId', () => {
    expect(
      resolveTenantId(undefined, ctxFor({ user: { tenantId: 't-jwt' } })),
    ).toBe('t-jwt');
  });

  it('ignores request.tenantId and the x-tenant-id header', () => {
    const request = {
      user: { tenantId: 't-jwt' },
      tenantId: 't-other',
      headers: { 'x-tenant-id': 't-header' },
    };
    expect(resolveTenantId(undefined, ctxFor(request))).toBe('t-jwt');
  });

  it('throws Unauthorized when there is no user', () => {
    const request = { tenantId: 't-other', headers: { 'x-tenant-id': 't-h' } };
    expect(() => resolveTenantId(undefined, ctxFor(request))).toThrow(
      UnauthorizedException,
    );
  });

  it('throws Unauthorized when the user has no tenantId', () => {
    expect(() => resolveTenantId(undefined, ctxFor({ user: {} }))).toThrow(
      UnauthorizedException,
    );
  });
});
