import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { IsNull, Repository } from 'typeorm';

import { CacheService } from '../../redis/cache.service';
import { User } from '../users/entities/user.entity';
import { UserStatus } from '../users/user.enums';
import { UsersService } from '../users/users.service';
import {
  AuthEvents,
  JWT_AUDIENCE,
  JWT_ISSUER,
  PasswordResetRequestedEvent,
  RegisteredEvent,
  SOCKET_AUDIENCE,
} from './auth.constants';
import { AuthStateService } from './auth-state.service';
import { LoginDto, RegisterDto, ResetPasswordDto } from './dto/auth.dto';
import { RefreshToken } from './entities/refresh-token.entity';

/** Parallel refreshes from several tabs within this window are not treated as theft. */
const ROTATION_GRACE_MS = 10_000;
const RESET_TTL_SECONDS = 30 * 60;
// Compared against when the email is unknown so response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 12);

export interface ClientInfo {
  ip?: string;
  userAgent?: string;
}

export interface IssuedTokens {
  accessToken: string;
  accessExpiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly events: EventEmitter2,
    private readonly cache: CacheService,
    private readonly authState: AuthStateService,
    @InjectRepository(RefreshToken)
    private readonly tokens: Repository<RefreshToken>,
  ) {}

  async register(dto: RegisterDto, client: ClientInfo) {
    const created = await this.users.create(dto);
    this.events.emit(AuthEvents.Registered, {
      userId: created.id,
      email: created.email,
      fullName: created.fullName,
      role: created.role,
    } satisfies RegisteredEvent);
    const user = await this.users.getById(created.id);
    return { user, tokens: await this.issue(user, client) };
  }

  async login(dto: LoginDto, client: ClientInfo) {
    const user = await this.users.findForLogin(dto.email);
    const ok = await bcrypt.compare(
      dto.password,
      user?.passwordHash ?? DUMMY_HASH,
    );
    if (!user || !ok)
      throw new UnauthorizedException('Email or password is incorrect');
    if (user.status === UserStatus.SUSPENDED) {
      throw new UnauthorizedException(
        'This account is suspended. Contact support.',
      );
    }
    await this.users.touchLogin(user.id);
    const profile = await this.users.getById(user.id);
    return { user: profile, tokens: await this.issue(profile, client) };
  }

  async refresh(rawToken: string | undefined, client: ClientInfo) {
    if (!rawToken) throw new UnauthorizedException('Please sign in again');
    const token = await this.tokens.findOne({
      where: { tokenHash: sha256(rawToken) },
    });
    if (!token || token.expiresAt < new Date()) {
      throw new UnauthorizedException('Please sign in again');
    }
    if (token.revokedAt) {
      const withinGrace =
        Date.now() - token.revokedAt.getTime() < ROTATION_GRACE_MS;
      if (!token.replacedById || !withinGrace) {
        // A rotated token came back: assume it was stolen and end every session in the family.
        await this.revokeFamily(token.familyId);
        this.logger.warn(
          { userId: token.userId },
          'refresh token reuse detected',
        );
        throw new UnauthorizedException('Please sign in again');
      }
    }
    const user = await this.users.getById(token.userId);
    if (user.status === UserStatus.SUSPENDED)
      throw new UnauthorizedException('Account suspended');

    const tokens = await this.issue(user, client, token.familyId);
    if (!token.revokedAt) {
      const replacement = await this.tokens.findOneOrFail({
        where: { tokenHash: sha256(tokens.refreshToken) },
        select: { id: true },
      });
      await this.tokens.update(token.id, {
        revokedAt: new Date(),
        replacedById: replacement.id,
      });
    }
    return { user, tokens };
  }

  async logout(rawToken: string | undefined) {
    if (!rawToken) return;
    await this.tokens.update(
      { tokenHash: sha256(rawToken), revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  async logoutEverywhere(userId: string) {
    await this.tokens.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    await this.authState.evict(userId);
  }

  async forgotPassword(email: string) {
    const user = await this.users.findForLogin(email);
    // Same response whether or not the email exists, and at most 3 mails per hour.
    if (!user || user.status === UserStatus.SUSPENDED) return;
    if ((await this.cache.hit(`pwreset:${user.id}`, 3600)) > 3) return;
    const token = randomBytes(32).toString('base64url');
    await this.cache.set(
      `pwreset:token:${sha256(token)}`,
      user.id,
      RESET_TTL_SECONDS,
    );
    const base = this.config.get<string>('FRONTEND_URL');
    this.events.emit(AuthEvents.PasswordResetRequested, {
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      resetUrl: `${base}/reset-password?token=${token}`,
    } satisfies PasswordResetRequestedEvent);
  }

  async resetPassword(dto: ResetPasswordDto) {
    const key = `pwreset:token:${sha256(dto.token)}`;
    const userId = await this.cache.get<string>(key);
    if (!userId)
      throw new UnauthorizedException(
        'This reset link is invalid or has expired',
      );
    await this.cache.del(key);
    await this.users.setPassword(userId, dto.password);
    await this.logoutEverywhere(userId);
    this.events.emit(AuthEvents.PasswordChanged, { userId });
  }

  /** Short-lived token the browser hands to the Socket.IO server. */
  socketTicket(userId: string) {
    return this.jwt.signAsync(
      { sub: userId },
      { audience: SOCKET_AUDIENCE, issuer: JWT_ISSUER, expiresIn: 60 },
    );
  }

  private async issue(
    user: User,
    client: ClientInfo,
    familyId: string = randomUUID(),
  ) {
    const accessExpiresIn = this.config.get<number>(
      'JWT_ACCESS_TTL_SECONDS',
      900,
    );
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, role: user.role },
      {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        expiresIn: accessExpiresIn,
      },
    );
    const refreshToken = randomBytes(48).toString('base64url');
    const days = this.config.get<number>('JWT_REFRESH_TTL_DAYS', 30);
    const refreshExpiresAt = new Date(Date.now() + days * 86_400_000);
    await this.tokens.insert({
      userId: user.id,
      tokenHash: sha256(refreshToken),
      familyId,
      expiresAt: refreshExpiresAt,
      ip: client.ip?.slice(0, 64) ?? null,
      userAgent: client.userAgent?.slice(0, 300) ?? null,
    });
    return {
      accessToken,
      accessExpiresIn,
      refreshToken,
      refreshExpiresAt,
    } satisfies IssuedTokens;
  }

  private async revokeFamily(familyId: string) {
    await this.tokens.update(
      { familyId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }
}
