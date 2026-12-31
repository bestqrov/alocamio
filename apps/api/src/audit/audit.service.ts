import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Known audit actions. Keep names stable: they are queried by the admin panel. */
export type AuditAction =
  | 'auth.register'
  | 'auth.login.success'
  | 'auth.login.failure'
  | 'auth.mfa.enabled'
  | 'auth.mfa.disabled'
  | 'auth.mfa.failure'
  | 'auth.mfa.recovery_used'
  | 'auth.password.reset_requested'
  | 'auth.password.reset'
  | 'auth.password.reset_failure'
  | 'auth.password.changed'
  | 'admin.password_reset.issued'
  | 'auth.logout'
  | 'auth.refresh.reuse_detected'
  | 'admin.role.granted'
  | 'admin.role.revoked'
  | 'admin.user.suspended'
  | 'admin.user.reactivated'
  | 'admin.created'
  | 'profile.updated'
  | 'carrier.profile.saved'
  | 'admin.carrier.reviewed'
  | 'company.created'
  | 'company.updated'
  | 'company.member.invited'
  | 'company.member.accepted'
  | 'company.member.declined'
  | 'company.member.removed'
  | 'admin.company.reviewed'
  | 'vehicle.created'
  | 'vehicle.updated'
  | 'vehicle.deactivated'
  | 'vehicle.driver.assigned'
  | 'admin.vehicle.reviewed'
  | 'vehicle.document.uploaded'
  | 'vehicle.document.deleted'
  | 'vehicle.document.accessed'
  | 'admin.document.reviewed'
  | 'account.document.uploaded'
  | 'account.document.deleted'
  | 'account.document.accessed'
  | 'admin.account_document.reviewed'
  | 'request.created'
  | 'request.updated'
  | 'request.published'
  | 'request.cancelled'
  | 'request.deleted'
  | 'request.media.uploaded'
  | 'request.media.deleted'
  | 'trip.created'
  | 'trip.updated'
  | 'trip.cancelled'
  | 'trip.departed'
  | 'trip.completed'
  | 'availability.created'
  | 'availability.updated'
  | 'availability.ended'
  | 'work_area.created'
  | 'work_area.updated'
  | 'work_area.deleted'
  | 'offer.created'
  | 'offer.revised'
  | 'offer.withdrawn'
  | 'offer.rejected'
  | 'offer.countered'
  | 'offer.accepted'
  | 'admin.pricing.created'
  | 'admin.pricing.activated'
  | 'admin.pricing.deactivated'
  | 'admin.service.changed'
  | 'voice.created'
  | 'voice.confirmed'
  | 'voice.discarded'
  | 'booking.pickup_started'
  | 'booking.picked_up'
  | 'booking.delivered'
  | 'booking.completed'
  | 'booking.cancelled'
  | 'booking.payment_reported'
  | 'dispute.opened'
  | 'dispute.attachment_added'
  | 'dispute.resolved'
  | 'review.created'
  | 'message.reported'
  | 'admin.conversation.accessed'
  | 'admin.message_report.resolved';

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
