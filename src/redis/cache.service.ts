import { randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import type Redis from 'ioredis';

import { REDIS } from './redis.constants';

const RELEASE_LOCK = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0`;

/**
 * Small Redis toolkit used across the domain:
 *
 * - getOrSet(): read-through cache with TTL. A Redis outage degrades to calling
 *   the loader directly, it never fails the request.
 * - Namespaces with versions: bump('garages') makes every cached garage search
 *   stale in O(1) instead of scanning keys.
 * - withLock(): short distributed lock (SET NX PX + compare-and-delete) to
 *   serialise work across API instances, e.g. two drivers grabbing one bay.
 */
@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private async version(namespace: string) {
    try {
      return (await this.redis.get(`v:${namespace}`)) ?? '0';
    } catch {
      return 'offline';
    }
  }

  async key(namespace: string, key: string) {
    return `c:${namespace}:${await this.version(namespace)}:${key}`;
  }

  async getOrSet<T>(
    namespace: string,
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    const fullKey = await this.key(namespace, key);
    try {
      const hit = await this.redis.get(fullKey);
      if (hit !== null) return JSON.parse(hit) as T;
    } catch (err) {
      this.logger.warn(
        `cache read failed (${(err as Error).message}); serving from source`,
      );
      return loader();
    }
    const value = await loader();
    this.redis
      .set(fullKey, JSON.stringify(value), 'EX', ttlSeconds)
      .catch((err: Error) =>
        this.logger.warn(`cache write failed: ${err.message}`),
      );
    return value;
  }

  /** Invalidate every key in a namespace. */
  async bump(...namespaces: string[]) {
    await Promise.all(
      namespaces.map((ns) =>
        this.redis
          .incr(`v:${ns}`)
          .catch((err: Error) => this.logger.warn(err.message)),
      ),
    );
  }

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.redis.get(key).catch(() => null);
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async set(key: string, value: unknown, ttlSeconds: number) {
    await this.redis
      .set(key, JSON.stringify(value), 'EX', ttlSeconds)
      .catch(() => undefined);
  }

  async del(...keys: string[]) {
    if (keys.length) await this.redis.del(...keys).catch(() => undefined);
  }

  async withLock<T>(
    resource: string,
    ttlMs: number,
    fn: () => Promise<T>,
  ): Promise<T> {
    const key = `lock:${resource}`;
    const token = randomUUID();
    const acquired = await this.redis.set(key, token, 'PX', ttlMs, 'NX');
    if (acquired !== 'OK') {
      throw new ConflictException(
        'Someone else is updating this right now. Please retry.',
      );
    }
    try {
      return await fn();
    } finally {
      await this.redis.eval(RELEASE_LOCK, 1, key, token).catch(() => undefined);
    }
  }

  /** True the first time a key is claimed within the TTL (idempotency guard). */
  async setIfAbsent(key: string, ttlSeconds: number) {
    const ok = await this.redis.set(`once:${key}`, '1', 'EX', ttlSeconds, 'NX');
    return ok === 'OK';
  }

  /** Fixed-window counter, e.g. for per-account abuse limits. */
  async hit(key: string, windowSeconds: number) {
    const k = `rl:${key}`;
    const count = await this.redis.incr(k);
    if (count === 1) await this.redis.expire(k, windowSeconds);
    return count;
  }
}
