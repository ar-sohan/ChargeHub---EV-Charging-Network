import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

import { CacheService } from './cache.service';
import { REDIS } from './redis.constants';

export { REDIS };

@Injectable()
class RedisShutdown implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}
  async onApplicationShutdown() {
    await this.redis.quit().catch(() => undefined);
  }
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const logger = new Logger('Redis');
        const client = new Redis(config.getOrThrow<string>('REDIS_URL'), {
          keyPrefix: 'ch:',
          maxRetriesPerRequest: 3,
          lazyConnect: false,
        });
        client.on('error', (err) => logger.error(err.message));
        return client;
      },
    },
    RedisShutdown,
    CacheService,
  ],
  exports: [REDIS, CacheService],
})
export class RedisModule {}
