import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';

import { AuthStateService } from '../auth/auth-state.service';
import { JWT_ISSUER, SOCKET_AUDIENCE } from '../auth/auth.constants';
import { UserRole, UserStatus } from '../users/user.enums';

export const userRoom = (id: string) => `user:${id}`;
export const roleRoom = (role: UserRole) => `role:${role}`;
export const garageRoom = (id: string) => `garage:${id}`;

/**
 * Push channel for notifications and live updates (bay availability, ticket
 * progress). Clients authenticate with a one-minute ticket from
 * GET /auth/socket-ticket because cookies don't cross to the socket origin.
 * The Redis adapter (see RedisIoAdapter) fans events out across instances.
 */
@WebSocketGateway({ namespace: '/realtime' })
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly authState: AuthStateService,
  ) {}

  async handleConnection(socket: Socket) {
    try {
      const ticket = (socket.handshake.auth as { ticket?: string })?.ticket;
      if (!ticket) throw new Error('missing ticket');
      const { sub } = await this.jwt.verifyAsync<{ sub: string }>(ticket, {
        audience: SOCKET_AUDIENCE,
        issuer: JWT_ISSUER,
      });
      const state = await this.authState.get(sub);
      if (!state || state.status === UserStatus.SUSPENDED)
        throw new Error('inactive account');
      (socket.data as { userId?: string }).userId = sub;
      await socket.join([userRoom(sub), roleRoom(state.role)]);
      socket.emit('ready', { userId: sub });
    } catch (err) {
      this.logger.debug(`socket rejected: ${(err as Error).message}`);
      socket.emit('unauthorized', { message: 'Session expired' });
      socket.disconnect(true);
    }
  }

  toUsers(userIds: string[], event: string, payload: unknown) {
    if (userIds.length)
      this.server?.to(userIds.map(userRoom)).emit(event, payload);
  }

  toRole(role: UserRole, event: string, payload: unknown) {
    this.server?.to(roleRoom(role)).emit(event, payload);
  }

  /** Public broadcast, e.g. a bay changed availability on a garage page. */
  broadcast(event: string, payload: unknown) {
    this.server?.emit(event, payload);
  }
}
