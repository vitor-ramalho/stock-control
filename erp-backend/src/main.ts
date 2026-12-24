import './common/utc-timezone';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { validationExceptionFactory } from './common/validation-messages';
import { InvalidInputFilter } from './common/filters/invalid-input.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });

  // Behind the VPS reverse proxy: makes req.ip the client IP so per-IP limits work.
  // Assumes exactly ONE reverse-proxy hop; with more (CDN + nginx) raise it or req.ip is a proxy IP.
  app.set('trust proxy', 1);
  app.disable('x-powered-by'); // don't advertise the framework

  // Enable CORS
  app.enableCors({
    origin: process.env.FRONTEND_URL || 'http://localhost:3001',
    credentials: true,
  });

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );

  app.useGlobalFilters(new InvalidInputFilter(app.get(HttpAdapterHost).httpAdapter));

  // Global prefix. The softv-admin internal API keeps its contract path (no /api); Caddy blocks it publicly.
  app.setGlobalPrefix('api', { exclude: ['internal/admin/v1/{*path}'] });

  const port = process.env.PORT || 3000;
  await app.listen(port);

  console.log(`🚀 Application is running on: http://localhost:${port}/api`);
}
bootstrap();
