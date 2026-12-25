import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { Reflector } from '@nestjs/core';
import type { Role } from '../generated/prisma/client';
import { AuthedRequest, IS_PUBLIC, ROLES_KEY } from '../common/decorators';
import { AuthService } from './auth.service';
import { ACCESS_COOKIE } from './cookies';

/** Global guard: every route requires a valid, non-revoked session unless marked @Public(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const token: unknown = req.cookies?.[ACCESS_COOKIE];
    if (typeof token !== 'string' || !token) throw new UnauthorizedException('not_authenticated');

    const user = await this.auth.authenticate(token);
    if (!user) throw new UnauthorizedException('not_authenticated');
    req.user = user;
    return true;
  }
}

const STAFF: readonly Role[] = ['ADMIN', 'SUPPORT'];

/**
 * Global guard: enforces @Roles(...) using roles loaded from the database, never from the client.
 * Staff-only routes also need a session that proved a second factor when ADMIN_MFA_REQUIRED is on.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Optional() @Inject(ENV) private readonly env?: Pick<Env, 'ADMIN_MFA_REQUIRED'>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (!required || required.length === 0) return true;
    const user = context.switchToHttp().getRequest<AuthedRequest>().user;
    if (!user) throw new UnauthorizedException('not_authenticated');
    if (!required.some((role) => user.roles.includes(role))) throw new ForbiddenException('insufficient_role');
    if (this.env?.ADMIN_MFA_REQUIRED && required.every((r) => STAFF.includes(r)) && !user.mfa) throw new ForbiddenException('mfa_required');
    return true;
  }
}
