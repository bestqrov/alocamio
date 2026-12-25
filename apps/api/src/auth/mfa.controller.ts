import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthRateLimit, AuthUser, CurrentUser } from '../common/decorators';
import { MfaService } from './mfa.service';

const codeBody = z.object({ code: z.string().trim().regex(/^\d{6}$/) }).strict();
const disableBody = z.object({ password: z.string().min(1).max(200), code: z.string().trim().min(6).max(20) }).strict();

@ApiTags('auth')
@Controller('auth/mfa')
export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  @Get()
  status(@CurrentUser() me: AuthUser) {
    return this.mfa.status(me);
  }

  @Post('setup')
  @HttpCode(200)
  setup(@CurrentUser() me: AuthUser) {
    return this.mfa.setup(me);
  }

  @Post('enable')
  @AuthRateLimit()
  @HttpCode(200)
  enable(@Body(new ZodValidationPipe(codeBody)) body: z.output<typeof codeBody>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.mfa.enable(me, req.ip ?? null, body.code);
  }

  @Post('disable')
  @AuthRateLimit()
  @HttpCode(200)
  disable(@Body(new ZodValidationPipe(disableBody)) body: z.output<typeof disableBody>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.mfa.disable(me, req.ip ?? null, body.password, body.code);
  }
}
