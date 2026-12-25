import { ConflictException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { User } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { ENV, Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from './password.service';
import { deriveKey, hashRecoveryCode, newRecoveryCodes, newTotpSecret, open, otpauthUrl, seal, verifyTotp } from './totp';

/**
 * TOTP second factor (spec §12: "MFA عند الإمكان", mandatory for staff routes in production).
 * The secret is sealed with AES-256-GCM; codes are single-use (last step stored); recovery codes are hashed and single-use.
 */
@Injectable()
export class MfaService {
  private readonly key: Buffer;

  constructor(
    @Inject(ENV) env: Env,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
  ) {
    this.key = deriveKey(env.MFA_ENCRYPTION_KEY);
  }

  async status(user: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { mfaEnabledAt: true, mfaRecoveryHashes: true } });
    return { enabled: !!u.mfaEnabledAt, recoveryCodesLeft: u.mfaEnabledAt ? u.mfaRecoveryHashes.length : 0, sessionVerified: !!user.mfa };
  }

  /** Starts enrolment: a new secret, shown once, active only after `enable` proves the app has it. */
  async setup(user: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (u.mfaEnabledAt) throw new ConflictException('mfa_already_enabled');
    const secret = newTotpSecret();
    await this.prisma.user.update({ where: { id: u.id }, data: { mfaSecret: seal(this.key, secret), mfaLastStep: null } });
    return { secret, otpauthUrl: otpauthUrl(secret, u.email ?? u.phone ?? u.id) };
  }

  async enable(user: AuthUser, ip: string | null, code: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (u.mfaEnabledAt) throw new ConflictException('mfa_already_enabled');
    if (!u.mfaSecret) throw new ConflictException('mfa_setup_required');
    const step = verifyTotp(open(this.key, u.mfaSecret), code);
    if (step === null) {
      await this.audit.log({ action: 'auth.mfa.failure', actorId: u.id, metadata: { during: 'enable' }, ip });
      throw new UnauthorizedException('invalid_otp');
    }
    const codes = newRecoveryCodes();
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.user.updateMany({
        where: { id: u.id, mfaEnabledAt: null },
        data: { mfaEnabledAt: new Date(), mfaLastStep: step, mfaRecoveryHashes: codes.map(hashRecoveryCode) },
      });
      if (r.count !== 1) throw new ConflictException('mfa_already_enabled');
      // The current session just proved the factor.
      await tx.authSession.update({ where: { id: user.sessionId }, data: { mfa: true } });
      await this.audit.log({ action: 'auth.mfa.enabled', actorId: u.id, entityType: 'user', entityId: u.id, ip }, tx);
    });
    return { recoveryCodes: codes };
  }

  /** Needs the password and a current code: a stolen session alone cannot remove the factor. */
  async disable(user: AuthUser, ip: string | null, password: string, code: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!u.mfaEnabledAt) throw new ConflictException('mfa_not_enabled');
    if (!(await this.passwords.verify(u.passwordHash, password))) throw new UnauthorizedException('invalid_credentials');
    if (!(await this.verifyForLogin(u, code, ip))) throw new UnauthorizedException('invalid_otp');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: u.id }, data: { mfaEnabledAt: null, mfaSecret: null, mfaLastStep: null, mfaRecoveryHashes: [] } });
      await tx.authSession.updateMany({ where: { userId: u.id }, data: { mfa: false } });
      await this.audit.log({ action: 'auth.mfa.disabled', actorId: u.id, entityType: 'user', entityId: u.id, ip }, tx);
    });
    return { enabled: false };
  }

  /** A TOTP code (newer than the last one used) or an unused recovery code. Consumes what it accepts. */
  async verifyForLogin(u: Pick<User, 'id' | 'mfaSecret' | 'mfaEnabledAt'>, input: string, ip: string | null): Promise<boolean> {
    if (!u.mfaEnabledAt || !u.mfaSecret) return false;
    const code = input.replace(/\s/g, '');
    if (/^\d{6}$/.test(code)) {
      const step = verifyTotp(open(this.key, u.mfaSecret), code);
      if (step !== null) {
        // Conditional on the stored step, so the same code cannot be used twice, even concurrently.
        const used = await this.prisma.$executeRaw`
          UPDATE users SET mfa_last_step = ${step} WHERE id = ${u.id}::uuid AND (mfa_last_step IS NULL OR mfa_last_step < ${step})`;
        if (used === 1) return true;
      }
    } else {
      const hash = hashRecoveryCode(code);
      const used = await this.prisma.$executeRaw`
        UPDATE users SET mfa_recovery_hashes = array_remove(mfa_recovery_hashes, ${hash}) WHERE id = ${u.id}::uuid AND ${hash} = ANY(mfa_recovery_hashes)`;
      if (used === 1) {
        await this.audit.log({ action: 'auth.mfa.recovery_used', actorId: u.id, entityType: 'user', entityId: u.id, ip });
        return true;
      }
    }
    await this.audit.log({ action: 'auth.mfa.failure', actorId: u.id, metadata: { kind: /^\d{6}$/.test(code) ? 'totp' : 'recovery' }, ip });
    return false;
  }
}
