import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

/**
 * Leaf constraint messages, without the "parent." path Nest prepends for nested DTOs,
 * so a pt-BR message on a nested field reaches the user as written ("Informe o e-mail").
 */
export function validationMessages(errors: ValidationError[]): string[] {
  return errors.flatMap((e) => [
    ...Object.values(e.constraints ?? {}),
    ...validationMessages(e.children ?? []),
  ]);
}

export const validationExceptionFactory = (errors: ValidationError[]) =>
  new BadRequestException(validationMessages(errors));
