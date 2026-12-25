import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { parseIdentifier, type LoginInput, type MeResponse, type RegisterData } from '@alocamio/shared';
import { Prisma, type Role } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ENV, Env } from '../config/env';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { MfaService } from './mfa.service';

export interface RequestContext {
  ip: string | null;
  userAgent: string | null;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

type UserWithRoles = Prisma.UserGetPayload<{ include: { roles: true } }>;

export function toMe(user: UserWithRoles): MeResponse {
  return {
    id: user.id,
    fullName: user.fullName,
    phone: user.phone,
    email: user.email,
    locale: user.locale,
    roles: user.roles.map((r) => r.role),
    status: user.status,
    createdAt: user.createdAt.toISOString(),
    mfaEnabled: !!user.mfaEnabledAt,
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
    private readonly mfa: MfaService,
  ) {}

  async register(data: RegisterData, ctx: RequestContext): Promise<{ user: MeResponse; tokens: IssuedTokens }> {
    const or: Prisma.UserWhereInput[] = [];
    if (data.phone) or.push({ phone: data.phone });
    if (data.email) or.push({ email: data.email });
    if (await this.prisma.user.findFirst({ where: { OR: or }, select: { id: true } })) {
      throw new ConflictException('account_exists');
    }

    const passwordHash = await this.passwords.hash(data.password);
    let user: UserWithRoles;
    try {
      user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            fullName: data.fullName,
            phone: data.phone ?? null,
            email: data.email ?? null,
            passwordHash,
            locale: data.locale,
            roles: { create: [{ role: data.role }] },
          },
          include: { roles: true },
        });
        await this.audit.log(
          { action: 'auth.register', actorId: created.id, entityType: 'user', entityId: created.id, metadata: { role: data.role }, ip: ctx.ip },
          tx,
        );
        return created;
      });
    } catch (e) {
      // Two sign-ups with the same phone/email at the same moment: the unique index decides.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('account_exists');
      throw e;
    }

    const tokens = await this.createSession(user.id, ctx);
    return { user: toMe(user), tokens };
  }

  async login(input: LoginInput, ctx: RequestContext): Promise<{ user: MeResponse; tokens: IssuedTokens }> {
    const identifier = parseIdentifier(input.identifier);
    const user = identifier
      ? await this.prisma.user.findUnique({
          where: identifier.kind === 'phone' ? { phone: identifier.value } : { email: identifier.value },
          include: { roles: true },
        })
      : null;

    const valid = user ? await this.passwords.verify(user.passwordHash, input.password) : (await this.passwords.verifyAgainstDummy(input.password), false);

    if (!user || !valid) {
      await this.audit.log({
        action: 'auth.login.failure',
        actorId: user?.id ?? null,
        metadata: { identifierKind: identifier?.kind ?? 'invalid' },
        ip: ctx.ip,
      });
      throw new UnauthorizedException('invalid_credentials');
    }
    if (user.status !== 'ACTIVE') throw new ForbiddenException('account_suspended');

    // Second factor, only after the password was right (so its existence is not revealed to guessers).
    let mfa = false;
    if (user.mfaEnabledAt) {
      if (!input.otp) throw new UnauthorizedException('mfa_required');
      if (!(await this.mfa.verifyForLogin(user, input.otp, ctx.ip))) throw new UnauthorizedException('invalid_otp');
      mfa = true;
    }

    const tokens = await this.createSession(user.id, ctx, randomUUID(), mfa);
    await this.audit.log({ action: 'auth.login.success', actorId: user.id, entityType: 'session', entityId: tokens.sessionId, ip: ctx.ip });
    return { user: toMe(user), tokens };
  }

  /**
   * Rotates a refresh token. Presenting a token that was already rotated or revoked
   * is treated as theft: the whole session family is revoked.
   */
  async refresh(refreshToken: string, ctx: RequestContext): Promise<IssuedTokens> {
    const tokenHash = this.tokens.hashToken(refreshToken);
    const session = await this.prisma.authSession.findUnique({ where: { tokenHash }, include: { user: true } });
    if (!session) throw new UnauthorizedException('invalid_session');

    if (session.revokedAt) {
      await this.revokeFamily(session.familyId);
      await this.audit.log({ action: 'auth.refresh.reuse_detected', actorId: session.userId, entityType: 'session', entityId: session.id, ip: ctx.ip });
      throw new UnauthorizedException('invalid_session');
    }
    if (session.expiresAt <= new Date() || session.user.status !== 'ACTIVE') {
      await this.revokeFamily(session.familyId);
      throw new UnauthorizedException('invalid_session');
    }

    const now = new Date();
    const claimed = await this.prisma.authSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: now } });
    if (claimed.count !== 1) {
      // Lost a race with another refresh using the same token.
      await this.revokeFamily(session.familyId);
      throw new UnauthorizedException('invalid_session');
    }
    return this.createSession(session.userId, ctx, session.familyId, session.mfa);
  }

  /** Revokes the session family identified by the refresh token and/or the access-token session id. */
  async logout(input: { refreshToken?: string; sessionId?: string }, ctx: RequestContext): Promise<void> {
    const where: Prisma.AuthSessionWhereInput[] = [];
    if (input.refreshToken) where.push({ tokenHash: this.tokens.hashToken(input.refreshToken) });
    if (input.sessionId) where.push({ id: input.sessionId });
    if (where.length === 0) return;
    const session = await this.prisma.authSession.findFirst({ where: { OR: where } });
    if (!session) return;
    await this.revokeFamily(session.familyId);
    await this.audit.log({ action: 'auth.logout', actorId: session.userId, entityType: 'session', entityId: session.id, ip: ctx.ip });
  }

  async me(userId: string): Promise<MeResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { roles: true } });
    return toMe(user);
  }

  /** Resolves an access token to an active user. Used by the global auth guard on every request. */
  async authenticate(accessToken: string): Promise<{ id: string; roles: Role[]; sessionId: string; mfa: boolean } | null> {
    const claims = await this.tokens.verifyAccess(accessToken);
    if (!claims) return null;
    const session = await this.prisma.authSession.findUnique({
      where: { id: claims.sid },
      include: { user: { include: { roles: true } } },
    });
    if (!session || session.userId !== claims.sub || session.revokedAt || session.user.status !== 'ACTIVE') return null;
    return { id: session.userId, roles: session.user.roles.map((r) => r.role), sessionId: session.id, mfa: session.mfa };
  }

  private async createSession(userId: string, ctx: RequestContext, familyId: string = randomUUID(), mfa = false): Promise<IssuedTokens> {
    const refreshToken = this.tokens.randomToken();
    const session = await this.prisma.authSession.create({
      data: {
        userId,
        familyId,
        tokenHash: this.tokens.hashToken(refreshToken),
        expiresAt: new Date(Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
        ip: ctx.ip?.slice(0, 64) ?? null,
        userAgent: ctx.userAgent?.slice(0, 255) ?? null,
        mfa,
      },
      select: { id: true },
    });
    const accessToken = await this.tokens.signAccess({ sub: userId, sid: session.id });
    return { accessToken, refreshToken, sessionId: session.id };
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.authSession.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
}
