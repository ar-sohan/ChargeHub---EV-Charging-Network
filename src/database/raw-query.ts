import type { DataSource, EntityManager } from 'typeorm';

/** Typed wrapper for hand-written SQL (TypeORM's query() returns any). */
export function rawQuery<T>(
  db: DataSource | EntityManager,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return db.query<T[]>(sql, params);
}
