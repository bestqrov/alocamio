import type { CookieOptions, Response } from 'express';
import type { Env } from '../config/env';
import { CSRF_COOKIE } from '../common/csrf.middleware';

export const ACCESS_COOKIE = 'ac_at';
export const REFRESH_COOKIE = 'ac_rt';
/** The refresh token is only ever sent to the auth endpoints. */
const REFRESH_PATH = '/api/v1/auth';

function base(env: Env): CookieOptions {
  return { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: 'lax' };
}

export function setAuthCookies(res: Response, env: Env, tokens: { accessToken: string; refreshToken: string }): void {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...base(env), path: '/', maxAge: env.ACCESS_TOKEN_TTL_SECONDS * 1000 });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...base(env),
    path: REFRESH_PATH,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400_000,
  });
}

export function clearAuthCookies(res: Response, env: Env): void {
  res.clearCookie(ACCESS_COOKIE, { ...base(env), path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...base(env), path: REFRESH_PATH });
}

/** Readable by the page (not httpOnly) so it can be echoed in the CSRF header. */
export function setCsrfCookie(res: Response, env: Env, token: string): void {
  res.cookie(CSRF_COOKIE, token, { httpOnly: false, secure: env.COOKIE_SECURE, sameSite: 'lax', path: '/' });
}
