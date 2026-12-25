import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Known audit actions. Keep names stable: they are queried by the admin panel. */
export type AuditAction =
  | 'auth.register'
  | 'auth.login.success'
  | 'auth.login.failure'
  | 'auth.logout'
  | 'auth.refresh.reuse_detected'
  | 'admin.role.granted'
  | 'admin.role.revoked'
  | 'admin.user.suspended'
  | 'admin.user.reactivated'
  | 'admin.created';

export interface AuditEntry {
  action: AuditAction;
  actorId?: string | null;
  entityType?: string;
  entityId?: string;
  /** Never put passwords, tokens or document contents here. */
  metadata?: Prisma.InputJsonValue;
  ip?: string | null;
}

type Db = Pick<PrismaService, 'auditLog'> | Prisma.TransactionClient;

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Writes an audit entry. Pass `tx` to make it part of the caller's transaction. */
  async log(entry: AuditEntry, tx?: Db): Promise<void> {
    const db = tx ?? this.prisma;
    await db.auditLog.create({
      data: {
        action: entry.action,
        actorId: entry.actorId ?? null,
        entityType: entry.entityType,
        entityId: entry.entityId,
        metadata: entry.metadata,
        ip: entry.ip ?? null,
      },
    });
  }
}
