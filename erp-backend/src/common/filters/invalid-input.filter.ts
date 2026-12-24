import { ArgumentsHost, BadRequestException, Catch } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { QueryFailedError } from 'typeorm';

// Postgres 22P02 = a value that can't be parsed as its column type (e.g. /products/abc for a uuid id).
// That is bad client input, not a server fault: answer 400 instead of the default 500.
@Catch(QueryFailedError)
export class InvalidInputFilter extends BaseExceptionFilter {
  catch(exception: QueryFailedError, host: ArgumentsHost) {
    const code = (exception.driverError as { code?: string } | undefined)?.code;
    if (code === '22P02') {
      return super.catch(new BadRequestException('Identificador inválido'), host);
    }
    return super.catch(exception, host);
  }
}
