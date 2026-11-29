import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';

import { SnakeNamingStrategy } from './snake-naming.strategy';

type DbEnv = Record<string, string | number | boolean | undefined>;

const bool = (v: unknown, fallback: boolean) =>
  v === undefined || v === '' ? fallback : v === true || v === 'true';

/**
 * One source of truth for database settings, shared by the Nest app and the
 * TypeORM CLI (migrations). Schema changes only ever happen through
 * migrations: `synchronize` is permanently off.
 */
export function buildDataSourceOptions(env: DbEnv): DataSourceOptions {
  const url = env.DATABASE_URL ? String(env.DATABASE_URL) : undefined;
  const ssl = bool(env.DB_SSL, Boolean(url));
  return {
    type: 'postgres',
    ...(url
      ? { url }
      : {
          host: String(env.DB_HOST ?? 'localhost'),
          port: Number(env.DB_PORT ?? 5432),
          username: String(env.DB_USER ?? 'postgres'),
          password: String(env.DB_PASSWORD ?? ''),
          database: String(env.DB_NAME ?? 'chargehub'),
        }),
    ssl: ssl ? { rejectUnauthorized: false } : false,
    namingStrategy: new SnakeNamingStrategy(),
    entities: [join(__dirname, '..', '**', '*.entity.{ts,js}')],
    migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
    migrationsTableName: 'schema_migrations',
    migrationsRun: bool(env.DB_RUN_MIGRATIONS, true),
    synchronize: false,
    logging: bool(env.DB_LOGGING, false)
      ? ['query', 'error']
      : env.NODE_ENV === 'test'
        ? false // expected constraint violations are asserted, not logged
        : ['error'],
    extra: { max: Number(env.DB_POOL_SIZE ?? 10) },
  };
}
