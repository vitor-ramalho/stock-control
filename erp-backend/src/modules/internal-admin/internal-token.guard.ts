import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';

export interface InternalAdminRequest {
  headers: Record<string, string | string[] | undefined>;
  adminActor?: string;
}

const MIN_TOKEN_LENGTH = 32;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const digest = (v: string) => createHash('sha256').update(v).digest();

/** Only guard of /internal/admin/v1: shared secret from softv-admin + the acting admin's e-mail. */
@Injectable()
export class InternalTokenGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<InternalAdminRequest>();
    const expected =
      this.config.get<string>('ADMIN_INTERNAL_TOKEN')?.trim() ?? '';
    // Fail closed: unset (or too short to be the generated secret) disables every internal route.
    if (expected.length < MIN_TOKEN_LENGTH) {
      throw new ServiceUnavailableException({
        code: 'INTERNAL_API_DISABLED',
        message: 'API interna de admin desativada',
      });
    }
    const auth = req.headers.authorization;
    const presented =
      typeof auth === 'string' && auth.startsWith('Bearer ')
        ? auth.slice(7)
        : '';
    // Hashing first gives equal-length buffers, so the comparison leaks neither content nor length.
    if (!presented || !timingSafeEqual(digest(presented), digest(expected))) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Token interno inválido',
      });
    }
    const actor = req.headers['x-admin-actor'];
    if (typeof actor !== 'string' || actor.length > 254 || !EMAIL.test(actor)) {
      throw new BadRequestException({
        code: 'ADMIN_ACTOR_REQUIRED',
        message: 'Header X-Admin-Actor (e-mail do admin) é obrigatório',
      });
    }
    req.adminActor = actor.toLowerCase();
    return true;
  }
}
