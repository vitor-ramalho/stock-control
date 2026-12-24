import { ArgumentsHost, BadRequestException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { QueryFailedError } from 'typeorm';
import { InvalidInputFilter } from './invalid-input.filter';

describe('InvalidInputFilter', () => {
  const host = {} as ArgumentsHost;
  let parent: jest.SpyInstance;
  beforeEach(() => {
    parent = jest.spyOn(BaseExceptionFilter.prototype, 'catch').mockImplementation(() => undefined);
  });
  afterEach(() => parent.mockRestore());

  const err = (code: string) =>
    new QueryFailedError('select', [], Object.assign(new Error('x'), { code }));

  it('maps an unparseable value (22P02) to 400', () => {
    new InvalidInputFilter().catch(err('22P02'), host);
    expect(parent.mock.calls[0][0]).toBeInstanceOf(BadRequestException);
  });

  it('leaves other database errors alone', () => {
    const e = err('23505');
    new InvalidInputFilter().catch(e, host);
    expect(parent.mock.calls[0][0]).toBe(e);
  });
});
