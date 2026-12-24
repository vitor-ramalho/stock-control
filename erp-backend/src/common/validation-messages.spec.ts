import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { validationExceptionFactory, validationMessages } from './validation-messages';

describe('validationMessages', () => {
  const errors: ValidationError[] = [
    { property: 'tenantSlug', constraints: { matches: 'slug inválido' }, children: [] },
    {
      property: 'user',
      children: [
        { property: 'email', constraints: { isEmail: 'E-mail inválido', isNotEmpty: 'Informe o e-mail' }, children: [] },
        { property: 'deep', children: [{ property: 'x', constraints: { a: 'nível 3' } }] },
      ],
    },
  ];

  it('flattens nested errors into their messages, without the parent path', () => {
    expect(validationMessages(errors)).toEqual(['slug inválido', 'E-mail inválido', 'Informe o e-mail', 'nível 3']);
  });

  it('builds a 400 whose message is that array', () => {
    const ex = validationExceptionFactory(errors);
    expect(ex).toBeInstanceOf(BadRequestException);
    expect((ex.getResponse() as { message: string[] }).message).toHaveLength(4);
  });
});
