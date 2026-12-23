import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Observable } from 'rxjs';
import { UserRole } from '../users/entities/user.entity';
import {
  ALLOW_WHEN_RESTRICTED_KEY,
  RestrictedAllowance,
} from './allow-when-restricted.decorator';
import { EntitlementsService } from './entitlements.service';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MESSAGES = {
  trial_expired:
    'Seu teste terminou e seus dados estão salvos. Fale com a softV para continuar.',
  cancelado:
    'Assinatura cancelada. Seus dados estão salvos. Fale com a softV para reativar.',
} as const;

interface Req {
  method: string;
  params?: { id?: string };
  body?: unknown;
  user?: { tenantId?: string; role?: string; userId?: string };
}

/**
 * Restrito (trial expired past grace, or cancelado): rejects mutating requests from tenant users with
 * 403 SUBSCRIPTION_RESTRICTED unless the handler/class opted in with @AllowWhenRestricted. Global
 * interceptor so it runs after the controller-level JwtAuthGuard (req.user exists).
 */
@Injectable()
export class SubscriptionAccessInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementsService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<Req>();
    const { user } = req;
    if (
      !MUTATING.has(req.method) ||
      !user?.tenantId ||
      user.role === UserRole.SUPERADMIN
    ) {
      return next.handle();
    }

    const allowance = this.reflector.getAllAndOverride<
      RestrictedAllowance | undefined
    >(ALLOW_WHEN_RESTRICTED_KEY, [context.getHandler(), context.getClass()]);
    if (allowance === 'always') return next.handle();

    if (allowance === 'self-password' && this.isOwnPasswordChange(req))
      return next.handle();

    const { state, access } = await this.entitlements.access(user.tenantId);
    if (access === 'full') return next.handle();
    if (
      allowance === 'receivable-title' &&
      (await this.isReceivable(user.tenantId, req.params?.id))
    ) {
      return next.handle();
    }
    const reason = state === 'cancelado' ? 'cancelado' : 'trial_expired';
    throw new ForbiddenException({
      code: 'SUBSCRIPTION_RESTRICTED',
      reason,
      message: MESSAGES[reason],
    });
  }

  private isOwnPasswordChange(req: Req): boolean {
    const body = req.body;
    if (!body || typeof body !== 'object') return false;
    const keys = Object.keys(body);
    return (
      !!req.params?.id &&
      req.params.id === req.user?.userId &&
      keys.length === 1 &&
      keys[0] === 'password'
    );
  }

  private async isReceivable(tenantId: string, titleId?: string) {
    if (!titleId || !/^[0-9a-f-]{36}$/i.test(titleId)) return false;
    const rows: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM financial_titles WHERE id = $1 AND "tenantId" = $2 AND type = 'receber'`,
      [titleId, tenantId],
    );
    return rows.length > 0;
  }
}
