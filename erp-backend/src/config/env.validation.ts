const MIN_ENCRYPTION_KEY_LENGTH = 32;

export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const missing = ['JWT_SECRET', 'JWT_REFRESH_SECRET'].filter((name) => {
    const value = config[name];
    return typeof value !== 'string' || value.trim() === '';
  });
  if (missing.length) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}`,
    );
  }

  const key = config.SECRET_ENCRYPTION_KEY;
  if (typeof key !== 'string' || key.length < MIN_ENCRYPTION_KEY_LENGTH) {
    throw new Error(
      `SECRET_ENCRYPTION_KEY is required and must be at least ${MIN_ENCRYPTION_KEY_LENGTH} characters`,
    );
  }

  return config;
}
