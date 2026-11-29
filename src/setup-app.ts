import {
  INestApplication,
  RequestMethod,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';

import {
  AllExceptionsFilter,
  ErrorMapper,
} from './common/filters/all-exceptions.filter';
import type { Env } from './config/env.validation';
import { RedisIoAdapter } from './modules/notifications/redis-io.adapter';

export const API_PREFIX = 'api';

/** Error mappers registered by infrastructure layers (database, etc.). */
export const errorMappers: ErrorMapper[] = [];

/**
 * Shared bootstrap used by main.ts and the e2e tests, so tests exercise the
 * exact same middleware, validation and error handling as production.
 */
export async function setupApp<T extends INestApplication>(app: T): Promise<T> {
  const config = app.get(ConfigService<Env, true>);
  const express = app as unknown as NestExpressApplication;

  app.useLogger(app.get(Logger));
  express.set('trust proxy', config.get('TRUST_PROXY', { infer: true }));
  express.disable('x-powered-by');

  app.use(helmet());
  app.use(compression());
  app.use(cookieParser());

  const origins = config
    .get('CORS_ORIGINS', { infer: true })
    .split(',')
    .map((o: string) => o.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins, credentials: true });

  // /api/v1/... — health checks stay unversioned for load balancers.
  app.setGlobalPrefix(API_PREFIX, {
    exclude: [{ path: 'health/{*rest}', method: RequestMethod.GET }],
  });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      // One clear message per field instead of every failed rule.
      stopAtFirstError: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter(errorMappers));
  app.enableShutdownHooks();

  const io = new RedisIoAdapter(app);
  await io.connect();
  app.useWebSocketAdapter(io);

  if (config.get('SWAGGER_ENABLED', { infer: true })) {
    const doc = new DocumentBuilder()
      .setTitle('ChargeHub API')
      .setDescription(
        'Marketplace API for EV parking and charging: garage owners list bays, drivers book ' +
          'time slots, technicians handle maintenance, admins verify payments.',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .addCookieAuth('ch_at')
      .build();
    SwaggerModule.setup(
      `${API_PREFIX}/docs`,
      app,
      () => SwaggerModule.createDocument(app, doc),
      {
        jsonDocumentUrl: `${API_PREFIX}/docs/openapi.json`,
      },
    );
  }
  return app;
}
