import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';

import { UserRole, UserStatus } from '../../users/user.enums';

export const IS_PUBLIC = 'auth:isPublic';
export const ROLES = 'auth:roles';
export const ALLOW_PENDING = 'auth:allowPending';

/** Route needs no login. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Route is limited to the listed roles (checked after authentication). */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

/** Accounts still waiting for approval may call this route (e.g. /me). */
export const AllowPending = () => SetMetadata(ALLOW_PENDING, true);

/** The authenticated caller, attached to the request by AccessTokenGuard. */
export class AuthUser {
  id!: string;
  role!: UserRole;
  status!: UserStatus;
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser =>
    ctx.switchToHttp().getRequest<{ user: AuthUser }>().user,
);
