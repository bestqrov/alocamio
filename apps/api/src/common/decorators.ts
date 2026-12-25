import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { Role } from '../generated/prisma/client';

export const IS_PUBLIC = 'isPublic';
export const ROLES_KEY = 'roles';
export const AUTH_RATE_LIMIT = 'authRateLimit';

/** Route needs no signed-in user. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Signed-in user must hold at least one of these roles. Checked in the backend on every request. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Applies the stricter sign-in/sign-up rate limit to the route. */
export const AuthRateLimit = () => SetMetadata(AUTH_RATE_LIMIT, true);

export interface AuthUser {
  id: string;
  roles: Role[];
  sessionId: string;
  /** The session proved a second factor. */
  mfa?: boolean;
}

export type AuthedRequest = Request & { user?: AuthUser };

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.user) throw new Error('CurrentUser used on a route without authentication');
  return req.user;
});

