import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { adminActorContext } from '../entitlements/admin-actor-context';
import { InternalAdminRequest } from './internal-token.guard';

/** Runs the handler with the admin e-mail in scope so every audit row it writes carries it. */
@Injectable()
export class AdminActorInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const actor = context
      .switchToHttp()
      .getRequest<InternalAdminRequest>().adminActor;
    // next.handle() binds the async context at call time (Nest AsyncResource.bind), so run() covers the handler.
    return actor
      ? adminActorContext.run(actor, () => next.handle())
      : next.handle();
  }
}
