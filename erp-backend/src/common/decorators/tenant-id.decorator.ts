import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

interface TenantScopedRequest {
  user?: { tenantId?: string };
}

// Tenant comes only from the authenticated JWT user; client headers are never trusted.
export function resolveTenantId(data: unknown, ctx: ExecutionContext): string {
  const request = ctx.switchToHttp().getRequest<TenantScopedRequest>();
  const tenantId = request.user?.tenantId;
  if (!tenantId) {
    throw new UnauthorizedException('Tenant context is missing');
  }
  return tenantId;
}

export const TenantId = createParamDecorator(resolveTenantId);
