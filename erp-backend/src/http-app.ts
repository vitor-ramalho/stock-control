import { ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { InvalidInputFilter } from './common/filters/invalid-input.filter';
import { validationExceptionFactory } from './common/validation-messages';

/** HTTP setup shared by main.ts and the e2e suites that need the real prefix/CORS (cookies). */
export function configureApp(app: NestExpressApplication) {
  // Behind the VPS reverse proxy: makes req.ip the client IP so per-IP limits work.
  // Assumes exactly ONE reverse-proxy hop; with more (CDN + nginx) raise it or req.ip is a proxy IP.
  app.set('trust proxy', 1);
  app.disable('x-powered-by'); // don't advertise the framework

  // credentials: the Fidelidade card cookie travels on the front's fetch (same-site app/api domains).
  app.enableCors({
    origin: process.env.FRONTEND_URL || 'http://localhost:3001',
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );

  app.useGlobalFilters(
    new InvalidInputFilter(app.get(HttpAdapterHost).httpAdapter),
  );

  // Global prefix. The softv-admin internal API keeps its contract path (no /api); Caddy blocks it publicly.
  app.setGlobalPrefix('api', { exclude: ['internal/admin/v1/{*path}'] });
}
