import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { changePasswordSchema, forgotPasswordSchema, resetPasswordSchema } from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthRateLimit, AuthUser, CurrentUser, Public, Roles } from '../common/decorators';
import { PasswordRecoveryService } from './password-recovery.service';

const pipe = <T extends z.ZodType>(s: T) => new ZodValidationPipe(s);
const ip = (req: Request) => req.ip ?? null;

@ApiTags('auth')
@Controller()
export class PasswordController {
  constructor(private readonly recovery: PasswordRecoveryService) {}

  @Public()
  @AuthRateLimit()
  @Post('auth/password/forgot')
  @HttpCode(202)
  forgot(@Body(pipe(forgotPasswordSchema)) body: z.output<typeof forgotPasswordSchema>, @Req() req: Request): { ok: true } {
    this.recovery.request(body.identifier, ip(req));
    return { ok: true };
  }

  @Public()
  @AuthRateLimit()
  @Post('auth/password/reset')
  @HttpCode(204)
  async reset(@Body(pipe(resetPasswordSchema)) body: z.output<typeof resetPasswordSchema>, @Req() req: Request): Promise<void> {
    await this.recovery.reset(body.identifier, body.code, body.newPassword, ip(req));
  }

  @AuthRateLimit()
  @Post('me/password')
  @HttpCode(204)
  async change(@Body(pipe(changePasswordSchema)) body: z.output<typeof changePasswordSchema>, @CurrentUser() me: AuthUser, @Req() req: Request): Promise<void> {
    await this.recovery.change(me, body.currentPassword, body.newPassword, ip(req));
  }
}

@ApiTags('admin')
@Roles('ADMIN')
@Controller('admin')
export class AdminPasswordResetController {
  constructor(private readonly recovery: PasswordRecoveryService) {}

  @Get('password-resets')
  waiting() {
    return this.recovery.waiting();
  }

  @Post('users/:id/password-reset')
  @HttpCode(200)
  issue(@Param('id', new ZodValidationPipe(z.uuid())) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.recovery.issue(me, ip(req), id);
  }
}
