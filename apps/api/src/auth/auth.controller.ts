import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { loginSchema, registerSchema, type LoginInput, type MeResponse, type RegisterData } from '@alocamio/shared';
import { ENV, Env } from '../config/env';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthRateLimit, AuthUser, CurrentUser, Public, type AuthedRequest } from '../common/decorators';
import { AuthService, RequestContext } from './auth.service';
import { TokenService } from './token.service';
import { ACCESS_COOKIE, REFRESH_COOKIE, clearAuthCookies, setAuthCookies, setCsrfCookie } from './cookies';

function context(req: Request): RequestContext {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null };
}

function cookie(req: Request, name: string): string | undefined {
  const value: unknown = req.cookies?.[name];
  return typeof value === 'string' && value ? value : undefined;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Issues the CSRF cookie. Call once before the first POST. */
  @Public()
  @Get('csrf')
  csrf(@Res({ passthrough: true }) res: Response): { csrfToken: string } {
    const csrfToken = this.tokens.randomToken();
    setCsrfCookie(res, this.env, csrfToken);
    return { csrfToken };
  }

  @Public()
  @AuthRateLimit()
  @Post('register')
  @ApiBody({ schema: z.toJSONSchema(registerSchema, { io: 'input' }) as object })
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterData,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: MeResponse }> {
    const { user, tokens } = await this.auth.register(body, context(req));
    setAuthCookies(res, this.env, tokens);
    return { user };
  }

  @Public()
  @AuthRateLimit()
  @Post('login')
  @HttpCode(200)
  @ApiBody({ schema: z.toJSONSchema(loginSchema) as object })
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: MeResponse }> {
    const { user, tokens } = await this.auth.login(body, context(req));
    setAuthCookies(res, this.env, tokens);
    return { user };
  }

  @Public()
  @AuthRateLimit()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<{ ok: true }> {
    const token = cookie(req, REFRESH_COOKIE);
    if (!token) throw new UnauthorizedException('invalid_session');
    try {
      setAuthCookies(res, this.env, await this.auth.refresh(token, context(req)));
    } catch (e) {
      clearAuthCookies(res, this.env);
      throw e;
    }
    return { ok: true };
  }

  /** Public so that a user with an expired access token can still sign out. */
  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response): Promise<{ ok: true }> {
    const accessToken = cookie(req, ACCESS_COOKIE);
    const claims = accessToken ? await this.tokens.verifyAccess(accessToken) : null;
    await this.auth.logout({ refreshToken: cookie(req, REFRESH_COOKIE), sessionId: claims?.sid }, context(req));
    clearAuthCookies(res, this.env);
    return { ok: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    return this.auth.me(user.id);
  }
}
