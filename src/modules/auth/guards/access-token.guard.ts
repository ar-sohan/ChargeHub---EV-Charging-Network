import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

import { UserStatus } from '../../users/user.enums';
import { AuthStateService } from '../auth-state.service';
import { ACCESS_COOKIE, JWT_AUDIENCE, JWT_ISSUER } from '../auth.constants';
import {
  ALLOW_PENDING,
  AuthUser,
  IS_PUBLIC,
  ROLES,
} from '../decorators/auth.decorators';

export interface AccessTokenPayload {
  sub: string;
  role: string;
}

/**
 * Global guard. Accepts the access token from the httpOnly cookie (browsers) or
 * an Authorization: Bearer header (mobile apps, Swagger, scripts), then applies
 * account status and role rules. Deny by default: routes opt out with @Public().
 */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly authState: AuthStateService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC,
      targets,
    );
    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();

    const token = this.extract(req);
    if (!token) {
      if (isPublic) return true;
      throw new UnauthorizedException('Please sign in to continue');
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
    } catch {
      if (isPublic) return true; // stale cookie on a public page is not an error
      throw new UnauthorizedException('Your session has expired');
    }

    const state = await this.authState.get(payload.sub);
    if (!state || state.status === UserStatus.SUSPENDED) {
      // Public pages stay browsable; the account itself is locked out.
      if (isPublic) return true;
      if (!state) throw new UnauthorizedException('Account no longer exists');
      throw new ForbiddenException(
        'This account is suspended. Contact support.',
      );
    }
    req.user = { id: payload.sub, role: state.role, status: state.status };
    if (isPublic) return true;

    const allowPending = this.reflector.getAllAndOverride<boolean>(
      ALLOW_PENDING,
      targets,
    );
    if (state.status === UserStatus.PENDING_APPROVAL && !allowPending) {
      throw new ForbiddenException(
        'Your account is waiting for admin approval',
      );
    }

    const roles = this.reflector.getAllAndOverride<string[]>(ROLES, targets);
    if (roles?.length && !roles.includes(state.role)) {
      throw new ForbiddenException('You do not have access to this resource');
    }
    return true;
  }

  private extract(req: Request): string | undefined {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) return header.slice(7);
    return (req.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
  }
}
