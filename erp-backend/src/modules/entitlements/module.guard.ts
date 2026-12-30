import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EntitlementsService } from './entitlements.service';
import { ModuleKey } from './module-keys';
import { REQUIRES_MODULE_KEY } from './requires-module.decorator';

/** Must run after JwtAuthGuard (needs req.user.tenantId). No bypass, not even for superadmin. */
@Injectable()
export class ModuleGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const module = this.reflector.getAllAndOverride<
      ModuleKey | ModuleKey[] | undefined
    >(REQUIRES_MODULE_KEY, [context.getHandler(), context.getClass()]);
    if (!module) return true;
    const anyOf = [module].flat();

    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: { tenantId?: string } }>();
    const tenantId = user?.tenantId;
    const enabled =
      !!tenantId &&
      (
        await Promise.all(
          anyOf.map((m) => this.entitlements.isEnabled(tenantId, m)),
        )
      ).some(Boolean);
    if (!enabled) {
      throw new ForbiddenException({
        code: 'MODULE_DISABLED',
        module,
        message: `Módulo "${module}" não contratado`,
      });
    }
    return true;
  }
}
