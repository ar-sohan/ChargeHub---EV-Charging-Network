import { INestApplicationContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Socket.IO adapter backed by Redis pub/sub: an event emitted on one API
 * instance reaches sockets connected to any instance.
 */
export class RedisIoAdapter extends IoAdapter {
  private adapter?: ReturnType<typeof createAdapter>;
  private clients: Redis[] = [];

  constructor(private readonly ctx: INestApplicationContext) {
    super(ctx);
  }

  connect() {
    const url = this.ctx.get(ConfigService).getOrThrow<string>('REDIS_URL');
    const pub = new Redis(url);
    const sub = pub.duplicate();
    this.clients = [pub, sub];
    this.adapter = createAdapter(pub, sub, { key: 'ch:sio' });
  }

  createIOServer(port: number, options?: ServerOptions) {
    const config = this.ctx.get(ConfigService);
    const origins = config
      .getOrThrow<string>('CORS_ORIGINS')
      .split(',')
      .map((o) => o.trim());
    const server = super.createIOServer(port, {
      ...options,
      cors: { origin: origins, credentials: true },
      transports: ['websocket', 'polling'],
    }) as Server;
    if (this.adapter) server.adapter(this.adapter);
    return server;
  }

  async close(server: Parameters<IoAdapter['close']>[0]) {
    await super.close(server);
    await Promise.all(this.clients.map((c) => c.quit().catch(() => undefined)));
  }
}
