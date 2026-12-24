import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { QueryFailedError } from 'typeorm';

const DEFAULT_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  503: 'SERVICE_UNAVAILABLE',
};

/** Contract error shape `{ error: { code, message } }` for every /internal/admin/v1 response. */
@Catch()
export class InternalAdminErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(InternalAdminErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, code, message } = toError(exception);
    if (status >= 500 && status !== 503) this.logger.error(exception);
    res.status(status).json({ error: { code, message } });
  }
}

export function toError(exception: unknown): {
  status: number;
  code: string;
  message: string;
} {
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const body = exception.getResponse();
    const obj =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const raw = typeof body === 'string' ? body : obj.message;
    const message = Array.isArray(raw)
      ? [...new Set(raw)].join('; ')
      : typeof raw === 'string'
        ? raw
        : exception.message;
    const code =
      typeof obj.code === 'string'
        ? obj.code
        : (DEFAULT_CODES[status] ?? 'ERROR');
    return { status, code, message };
  }
  // Postgres 22P02: unparsable value for the column type, i.e. bad client input (same as InvalidInputFilter).
  if (
    exception instanceof QueryFailedError &&
    (exception.driverError as { code?: string } | undefined)?.code === '22P02'
  ) {
    return {
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Identificador inválido',
    };
  }
  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    code: 'INTERNAL_ERROR',
    message: 'Erro interno',
  };
}
