import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { MeResponse, Pagination } from '@alocamio/shared';
import { Prisma, type Role, type UserStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { toMe } from '../auth/auth.service';

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

interface Actor {
  id: string;
  ip: string | null;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(p: Pagination, status?: UserStatus): Promise<Page<MeResponse>> {
    const where: Prisma.UserWhereInput = status ? { status } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        include: { roles: true },
        orderBy: { createdAt: 'desc' },
        skip: (p.page - 1) * p.pageSize,
        take: p.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items: items.map(toMe), page: p.page, pageSize: p.pageSize, total };
  }

  async grantRole(actor: Actor, userId: string, role: Role): Promise<MeResponse> {
    return this.prisma.$transaction(async (tx) => {
      await this.requireUser(tx, userId);
      const created = await tx.userRole.createMany({ data: [{ userId, role, grantedById: actor.id }], skipDuplicates: true });
      if (created.count > 0) {
        await this.audit.log({ action: 'admin.role.granted', actorId: actor.id, entityType: 'user', entityId: userId, metadata: { role }, ip: actor.ip }, tx);
      }
      return toMe(await tx.user.findUniqueOrThrow({ where: { id: userId }, include: { roles: true } }));
    });
  }

  async revokeRole(actor: Actor, userId: string, role: Role): Promise<MeResponse> {
    if (actor.id === userId && role === 'ADMIN') throw new BadRequestException('cannot_revoke_own_admin');
    return this.prisma.$transaction(async (tx) => {
      await this.requireUser(tx, userId);
      const removed = await tx.userRole.deleteMany({ where: { userId, role } });
      if (removed.count > 0) {
        await this.audit.log({ action: 'admin.role.revoked', actorId: actor.id, entityType: 'user', entityId: userId, metadata: { role }, ip: actor.ip }, tx);
      }
      return toMe(await tx.user.findUniqueOrThrow({ where: { id: userId }, include: { roles: true } }));
    });
  }

  /** Suspends the account and ends all of its sessions immediately. */
  async suspend(actor: Actor, userId: string, reason: string): Promise<MeResponse> {
    if (actor.id === userId) throw new BadRequestException('cannot_suspend_self');
    return this.prisma.$transaction(async (tx) => {
      await this.requireUser(tx, userId);
      const user = await tx.user.update({
        where: { id: userId },
        data: { status: 'SUSPENDED', suspendedReason: reason },
        include: { roles: true },
      });
      await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({ action: 'admin.user.suspended', actorId: actor.id, entityType: 'user', entityId: userId, metadata: { reason }, ip: actor.ip }, tx);
      return toMe(user);
    });
  }

  async reactivate(actor: Actor, userId: string): Promise<MeResponse> {
    return this.prisma.$transaction(async (tx) => {
      await this.requireUser(tx, userId);
      const user = await tx.user.update({
        where: { id: userId },
        data: { status: 'ACTIVE', suspendedReason: null },
        include: { roles: true },
      });
      await this.audit.log({ action: 'admin.user.reactivated', actorId: actor.id, entityType: 'user', entityId: userId, ip: actor.ip }, tx);
      return toMe(user);
    });
  }

  async auditLogs(p: Pagination, filter: { actorId?: string; action?: string }) {
    const where: Prisma.AuditLogWhereInput = { actorId: filter.actorId, action: filter.action };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (p.page - 1) * p.pageSize, take: p.pageSize }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items, page: p.page, pageSize: p.pageSize, total };
  }

  private async requireUser(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    if (!(await tx.user.findUnique({ where: { id: userId }, select: { id: true } }))) throw new NotFoundException('user_not_found');
  }
}
