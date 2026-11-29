import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import { AppModule } from '../src/app.module';
import { setupApp } from '../src/setup-app';

describe('Platform (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = await setupApp(
      moduleRef.createNestApplication<INestApplication<App>>({ rawBody: true }),
    );
    await app.init();
  });

  afterAll(() => app.close());

  it('reports liveness', () =>
    request(app.getHttpServer()).get('/health/live').expect(200));

  it('returns the standard error shape for unknown routes', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/nope')
      .expect(404);
    expect(res.body).toMatchObject({ statusCode: 404, path: '/api/v1/nope' });
    expect(res.headers['x-request-id']).toBeDefined();
  });
});
