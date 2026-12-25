import { JwtService } from '@nestjs/jwt';
import { loadEnv } from '../config/env';
import { TokenService } from './token.service';

const env = loadEnv({ DATABASE_URL: 'postgres://x', JWT_ACCESS_SECRET: 'a'.repeat(32), STORAGE_SIGNING_SECRET: 's'.repeat(32), NODE_ENV: 'test' });

describe('TokenService', () => {
  const jwt = new JwtService();
  const tokens = new TokenService(jwt, env);

  it('round-trips access claims', async () => {
    const token = await tokens.signAccess({ sub: 'user-1', sid: 'session-1' });
    await expect(tokens.verifyAccess(token)).resolves.toEqual({ sub: 'user-1', sid: 'session-1' });
  });

  it('rejects a token signed with another secret', async () => {
    const other = new TokenService(jwt, { ...env, JWT_ACCESS_SECRET: 'b'.repeat(32) });
    const token = await other.signAccess({ sub: 'user-1', sid: 'session-1' });
    await expect(tokens.verifyAccess(token)).resolves.toBeNull();
  });

  it('rejects an expired token', async () => {
    const token = await jwt.signAsync(
      { sub: 'user-1', sid: 's', exp: Math.floor(Date.now() / 1000) - 10 },
      { secret: env.JWT_ACCESS_SECRET, issuer: 'alocamio-api', audience: 'alocamio-web' },
    );
    await expect(tokens.verifyAccess(token)).resolves.toBeNull();
  });

  it('rejects the "none" algorithm', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify({ sub: 'user-1', sid: 's', iss: 'alocamio-api', aud: 'alocamio-web' })).toString('base64url');
    await expect(tokens.verifyAccess(`${header}.${body}.`)).resolves.toBeNull();
  });

  it('creates distinct random tokens and stable hashes', () => {
    const a = tokens.randomToken();
    expect(a).not.toEqual(tokens.randomToken());
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(tokens.hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(tokens.hashToken(a)).toEqual(tokens.hashToken(a));
  });
});
