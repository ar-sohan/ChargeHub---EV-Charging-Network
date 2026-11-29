import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { CacheService } from '../../redis/cache.service';
import { User } from '../users/entities/user.entity';
import type { UserRole, UserStatus } from '../users/user.enums';

const TTL_SECONDS = 60;
const key = (userId: string) => `auth:user:${userId}`;

export interface AuthState {
  role: UserRole;
  status: UserStatus;
}

/**
 * Role and status of a user, cached in Redis for a minute. Every authenticated
 * request checks it, so a suspension takes effect immediately (we evict on
 * change) without hitting Postgres on every call.
 */
@Injectable()
export class AuthStateService {
  constructor(
    private readonly cache: CacheService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async get(userId: string): Promise<AuthState | null> {
    const cached = await this.cache.get<AuthState>(key(userId));
    if (cached) return cached;
    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, role: true, status: true },
    });
    if (!user) return null;
    const state = { role: user.role, status: user.status };
    await this.cache.set(key(userId), state, TTL_SECONDS);
    return state;
  }

  evict(userId: string) {
    return this.cache.del(key(userId));
  }
}
