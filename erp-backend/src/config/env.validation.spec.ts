import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  const valid = {
    JWT_SECRET: 'a',
    JWT_REFRESH_SECRET: 'b',
    SECRET_ENCRYPTION_KEY: 'x'.repeat(32),
  };

  it('returns the config when valid', () => {
    expect(validateEnv(valid)).toBe(valid);
  });

  it.each(['JWT_SECRET', 'JWT_REFRESH_SECRET'])(
    'throws when %s missing',
    (k) => {
      expect(() => validateEnv({ ...valid, [k]: undefined })).toThrow(k);
      expect(() => validateEnv({ ...valid, [k]: ' ' })).toThrow(k);
    },
  );

  it('throws when SECRET_ENCRYPTION_KEY is short or missing', () => {
    expect(() =>
      validateEnv({ ...valid, SECRET_ENCRYPTION_KEY: 'x'.repeat(31) }),
    ).toThrow('SECRET_ENCRYPTION_KEY');
    expect(() =>
      validateEnv({ ...valid, SECRET_ENCRYPTION_KEY: undefined }),
    ).toThrow('SECRET_ENCRYPTION_KEY');
  });
});
