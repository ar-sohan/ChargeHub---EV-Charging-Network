import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';

import { bootApp } from './utils';

describe('Platform (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await bootApp();
  });

  afterAll(() => app.close());

  it('reports liveness and readiness', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(200);
    const ready = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200);
    expect(ready.body.info).toMatchObject({
      database: { status: 'up' },
      redis: { status: 'up' },
    });
  });

  it('rejects anonymous access to protected routes', () =>
    request(app.getHttpServer()).get('/api/v1/users/me').expect(401));

  it('does not let anyone sign up as an admin', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Mallory',
        email: 'm@x.io',
        password: 'Password123',
        role: 'ADMIN',
      })
      .expect(400);
    expect(res.body.details).toEqual([
      'Choose driver, garage owner or technician',
    ]);
  });

  it('returns the standard error shape for unknown routes', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/nope')
      .expect(404);
    expect(res.body).toMatchObject({ statusCode: 404, path: '/api/v1/nope' });
    expect(res.headers['x-request-id']).toBeDefined();
  });
});
