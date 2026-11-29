import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';

import { AppModule } from '../src/app.module';
import { buildDataSourceOptions } from '../src/database/data-source-options';
import { UserRole } from '../src/modules/users/user.enums';
import { UsersService } from '../src/modules/users/users.service';
import { setupApp } from '../src/setup-app';

/** Fresh schema and empty Redis, then the real app with the production pipeline. */
export async function bootApp() {
  const ds = await new DataSource({
    ...buildDataSourceOptions(process.env),
    migrationsRun: false,
  }).initialize();
  await ds.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await ds.destroy();
  const redis = new Redis(process.env.REDIS_URL!);
  await redis.flushdb();
  await redis.quit();

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = setupApp(
    moduleRef.createNestApplication<INestApplication<App>>({ rawBody: true }),
  );
  await app.init();
  return app;
}

/** A logged-in client that carries its cookies, like a browser tab. */
export async function signUp(
  app: INestApplication<App>,
  body: Record<string, unknown>,
) {
  const agent = request.agent(app.getHttpServer());
  await agent
    .post('/api/v1/auth/register')
    .send({ password: 'Password123', ...body })
    .expect(201);
  return agent;
}

export async function makeAdmin(
  app: INestApplication<App>,
  email = 'admin@e2e.test',
) {
  await app.get(UsersService).create(
    {
      fullName: 'E2E Admin',
      email,
      password: 'Password123',
      role: UserRole.ADMIN,
    },
    { byAdmin: true },
  );
  const agent = request.agent(app.getHttpServer());
  await agent
    .post('/api/v1/auth/login')
    .send({ email, password: 'Password123' })
    .expect(200);
  return agent;
}

/** Poll until a condition holds (async webhooks, queues). */
export async function eventually<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  timeoutMs = 8000,
) {
  const end = Date.now() + timeoutMs;
  let last: T;
  do {
    last = await fn();
    if (ok(last)) return last;
    await new Promise((r) => setTimeout(r, 150));
  } while (Date.now() < end);
  throw new Error(
    `condition not met in ${timeoutMs}ms: ${JSON.stringify(last!)}`,
  );
}

/** Next aligned slot at least `hoursAhead` from now, in a 24h garage. */
export function window(hoursAhead: number, durationHours = 1) {
  const s = new Date();
  s.setUTCMinutes(0, 0, 0);
  s.setUTCHours(s.getUTCHours() + hoursAhead);
  return {
    startsAt: s.toISOString(),
    endsAt: new Date(s.getTime() + durationHours * 3_600_000).toISOString(),
  };
}

export function currentSlot(minutes = 45) {
  const s = new Date();
  s.setUTCSeconds(0, 0);
  s.setUTCMinutes(Math.floor(s.getUTCMinutes() / 15) * 15);
  return {
    startsAt: s.toISOString(),
    endsAt: new Date(s.getTime() + minutes * 60_000).toISOString(),
  };
}
