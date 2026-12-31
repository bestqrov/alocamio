import { randomInt } from 'node:crypto';
import { ConflictException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { RESET_CODE_ATTEMPTS, RESET_CODE_DIGITS, RESET_CODE_MINUTES, parseIdentifier } from '@alocamio/shared';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.module';
import { PasswordService } from './password.service';

const DAY = 86_400_000;
/** A request nobody answered is hidden after this long; the user simply asks again. */
const REQUEST_DAYS = 7;

/**
 * Password recovery without any message provider: the user asks on the login page, an administrator calls the phone
 * number on the account (never one given by the caller) and reads out a one-time code. A provider that sends the same
 * code by SMS or e-mail can be added later in `issue` without changing the rest.
 */
@Injectable()
export class PasswordRecoveryService {
  private readonly log = new Logger(PasswordRecoveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private find(raw: string) {
    const id = parseIdentifier(raw);
    if (!id) return Promise.resolve(null);
    return this.prisma.user.findUnique({ where: id.kind === 'phone' ? { phone: id.value } : { email: id.value }, include: { roles: true, passwordReset: true } });
  }

  /** Not awaited by the caller: the answer is the same, and as fast, whether or not the account exists. */
  request(identifier: string, ip: string | null): void {
    void this.record(identifier, ip).catch((e: Error) => this.log.warn(`reset request failed: ${e.message}`));
  }

  private async record(identifier: string, ip: string | null): Promise<void> {
    const user = await this.find(identifier);
    if (!user || user.status !== 'ACTIVE') return;
    const requestedAt = new Date();
    const waiting = user.passwordReset?.requestedAt && user.passwordReset.requestedAt.getTime() > Date.now() - DAY;
    // Leaves an issued code alone: a stranger asking again must not cancel it.
    await this.prisma.passwordReset.upsert({ where: { userId: user.id }, create: { userId: user.id, requestedAt }, update: waiting ? {} : { requestedAt } });
    if (!waiting) await this.audit.log({ action: 'auth.password.reset_requested', actorId: null, entityType: 'user', entityId: user.id, ip });
  }

  /** Waiting requests, oldest first. */
  async waiting() {
    const rows = await this.prisma.passwordReset.findMany({
      where: { requestedAt: { gt: new Date(Date.now() - REQUEST_DAYS * DAY) }, user: { status: 'ACTIVE', roles: { none: { role: { in: ['ADMIN', 'SUPPORT'] } } } } },
      include: { user: { select: { fullName: true, phone: true, email: true } } },
      orderBy: { requestedAt: 'asc' },
      take: 100,
    });
    return { items: rows.map((r) => ({ userId: r.userId, ...r.user, requestedAt: r.requestedAt, codeExpiresAt: r.codeHash && r.expiresAt! > new Date() ? r.expiresAt : null })) };
  }

  /** Returns the code once, to be read out to the account's own phone number. */
  async issue(admin: AuthUser, ip: string | null, userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
    if (!user) throw new NotFoundException('user_not_found');
    if (user.status !== 'ACTIVE') throw new ConflictException('account_suspended');
    // One administrator must not be able to take over another's account.
    if (user.roles.some((r) => r.role === 'ADMIN' || r.role === 'SUPPORT')) throw new ConflictException('staff_reset_not_allowed');
    const code = String(randomInt(0, 10 ** RESET_CODE_DIGITS)).padStart(RESET_CODE_DIGITS, '0');
    const data = { codeHash: await this.passwords.hash(code), issuedById: admin.id, expiresAt: new Date(Date.now() + RESET_CODE_MINUTES * 60_000), attempts: 0 };
    await this.prisma.$transaction(async (tx) => {
      await tx.passwordReset.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      await this.audit.log({ action: 'admin.password_reset.issued', actorId: admin.id, entityType: 'user', entityId: userId, ip }, tx);
    });
    return { code, expiresAt: data.expiresAt };
  }

  /** One error for every failure. Ends every session; the second factor, if any, is still asked at sign-in. */
  async reset(identifier: string, code: string, newPassword: string, ip: string | null): Promise<void> {
    const user = await this.find(identifier);
    const now = new Date();
    // The attempt is counted before the check, so parallel guesses cannot exceed the limit.
    const counted =
      user?.status === 'ACTIVE' && user.passwordReset?.codeHash
        ? await this.prisma.passwordReset.updateMany({
            where: { userId: user.id, codeHash: user.passwordReset.codeHash, expiresAt: { gt: now }, attempts: { lt: RESET_CODE_ATTEMPTS } },
            data: { attempts: { increment: 1 } },
          })
        : { count: 0 };
    const codeHash = user?.passwordReset?.codeHash;
    const valid = counted.count && codeHash ? await this.passwords.verify(codeHash, code) : (await this.passwords.verifyAgainstDummy(code), false);
    if (!user || !codeHash || !valid) {
      await this.audit.log({ action: 'auth.password.reset_failure', actorId: null, entityType: 'user', entityId: user?.id, ip });
      throw new UnauthorizedException('invalid_reset_code');
    }
    const passwordHash = await this.passwords.hash(newPassword);
    await this.prisma.$transaction(async (tx) => {
      const used = await tx.passwordReset.deleteMany({ where: { userId: user.id, codeHash } });
      if (!used.count) throw new UnauthorizedException('invalid_reset_code');
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
      await tx.authSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } });
      await this.notifications.notify(tx, [user.id], 'account.password_changed', {});
      await this.audit.log({ action: 'auth.password.reset', actorId: user.id, entityType: 'user', entityId: user.id, ip }, tx);
    });
  }

  /** Signed-in change: needs the current password, and signs out every other device. */
  async change(me: AuthUser, currentPassword: string, newPassword: string, ip: string | null): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { passwordHash: true } });
    if (!(await this.passwords.verify(user.passwordHash, currentPassword))) throw new ConflictException('wrong_current_password');
    const passwordHash = await this.passwords.hash(newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: me.id }, data: { passwordHash } });
      await tx.passwordReset.deleteMany({ where: { userId: me.id } });
      await tx.authSession.updateMany({ where: { userId: me.id, revokedAt: null, id: { not: me.sessionId } }, data: { revokedAt: new Date() } });
      await this.notifications.notify(tx, [me.id], 'account.password_changed', {});
      await this.audit.log({ action: 'auth.password.changed', actorId: me.id, entityType: 'user', entityId: me.id, ip }, tx);
    });
  }
}
