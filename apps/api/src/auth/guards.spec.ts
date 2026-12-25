import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Roles } from '../common/decorators';
import { RolesGuard } from './guards';
import type { Role } from '../generated/prisma/client';

class Ctl {
  @Roles('ADMIN')
  adminOnly() {}

  open() {}
}

function ctx(handler: () => void, user?: { roles: Role[] }): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => Ctl,
    switchToHttp: () => ({ getRequest: () => ({ user: user && { id: 'u', sessionId: 's', ...user } }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('allows routes without @Roles', () => {
    expect(guard.canActivate(ctx(Ctl.prototype.open, { roles: [] }))).toBe(true);
  });

  it('allows a user holding the role', () => {
    expect(guard.canActivate(ctx(Ctl.prototype.adminOnly, { roles: ['CUSTOMER', 'ADMIN'] }))).toBe(true);
  });

  it('forbids a user without the role', () => {
    expect(() => guard.canActivate(ctx(Ctl.prototype.adminOnly, { roles: ['CUSTOMER'] }))).toThrow(ForbiddenException);
  });

  it('rejects an anonymous request on a role-protected route', () => {
    expect(() => guard.canActivate(ctx(Ctl.prototype.adminOnly))).toThrow(UnauthorizedException);
  });
});
