import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { ROLES, USER_STATUSES, paginationSchema } from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { UsersService } from './users.service';

const uuid = z.uuid();
const listQuery = paginationSchema.extend({ status: z.enum(USER_STATUSES).optional() });
const auditQuery = paginationSchema.extend({ actorId: uuid.optional(), action: z.string().max(64).optional() });
const roleBody = z.object({ role: z.enum(ROLES) }).strict();
const suspendBody = z.object({ reason: z.string().trim().min(3).max(500) }).strict();

@ApiTags('admin')
@Roles('ADMIN')
@Controller('admin')
export class AdminUsersController {
  constructor(private readonly users: UsersService) {}

  @Get('users')
  list(@Query(new ZodValidationPipe(listQuery)) q: z.output<typeof listQuery>) {
    return this.users.list(q, q.status);
  }

  @Post('users/:id/roles')
  @HttpCode(200)
  grant(
    @Param('id', new ZodValidationPipe(uuid)) id: string,
    @Body(new ZodValidationPipe(roleBody)) body: z.output<typeof roleBody>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.users.grantRole({ id: me.id, ip: req.ip ?? null }, id, body.role);
  }

  @Delete('users/:id/roles/:role')
  revoke(
    @Param('id', new ZodValidationPipe(uuid)) id: string,
    @Param('role', new ZodValidationPipe(z.enum(ROLES))) role: (typeof ROLES)[number],
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.users.revokeRole({ id: me.id, ip: req.ip ?? null }, id, role);
  }

  @Post('users/:id/suspend')
  @HttpCode(200)
  suspend(
    @Param('id', new ZodValidationPipe(uuid)) id: string,
    @Body(new ZodValidationPipe(suspendBody)) body: z.output<typeof suspendBody>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.users.suspend({ id: me.id, ip: req.ip ?? null }, id, body.reason);
  }

  @Post('users/:id/reactivate')
  @HttpCode(200)
  reactivate(@Param('id', new ZodValidationPipe(uuid)) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.users.reactivate({ id: me.id, ip: req.ip ?? null }, id);
  }

  @Get('audit-logs')
  auditLogs(@Query(new ZodValidationPipe(auditQuery)) q: z.output<typeof auditQuery>) {
    return this.users.auditLogs(q, { actorId: q.actorId, action: q.action });
  }
}
