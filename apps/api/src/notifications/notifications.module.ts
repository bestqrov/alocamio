import { Body, ConflictException, Controller, Get, Global, HttpCode, Injectable, Module, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { markReadSchema, notificationsQuerySchema, pushSubscribeSchema, pushUnsubscribeSchema, type NotificationType } from '@alocamio/shared';
import type { Prisma } from '../generated/prisma/client';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { MANAGER_ROLES } from '../companies/membership.service';
import { PushService } from './push.service';

type Db = Prisma.TransactionClient | PrismaService;
export interface PartyRef {
  carrierUserId: string | null;
  companyId: string | null;
}

/**
 * In-platform notifications (spec §9). Written in the same transaction as the event they describe, so a rolled-back
 * action never notifies. Payloads hold ids and labels the recipient can already see; never phone numbers.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  /** The people who act for a carrier party: the carrier, or the company's active owners/managers (and the assigned driver). */
  async partyUsers(db: Db, party: PartyRef, vehicleId?: string): Promise<string[]> {
    const ids: string[] = [];
    if (party.carrierUserId) ids.push(party.carrierUserId);
    if (party.companyId) {
      const members = await db.companyMember.findMany({ where: { companyId: party.companyId, status: 'ACTIVE', role: { in: [...MANAGER_ROLES] } }, select: { userId: true } });
      ids.push(...members.map((m) => m.userId));
      if (vehicleId) {
        const v = await db.vehicle.findUnique({ where: { id: vehicleId }, select: { assignedDriverId: true } });
        if (v?.assignedDriverId) ids.push(v.assignedDriverId);
      }
    }
    return ids;
  }

  async notify(db: Db, userIds: readonly string[], type: NotificationType, data: Record<string, string | number | boolean | null>, exceptUserId?: string | null): Promise<void> {
    const to = [...new Set(userIds)].filter((id) => id && id !== exceptUserId);
    if (!to.length) return;
    // Without phone notifications nothing waits: turning them on later does not send old news.
    const pushedAt = this.push.enabled ? null : new Date();
    await db.notification.createMany({ data: to.map((userId) => ({ userId, type, data, pushedAt })) });
  }

  async list(userId: string, q: z.output<typeof notificationsQuerySchema>) {
    const where: Prisma.NotificationWhereInput = { userId, ...(q.unread === 'true' ? { readAt: null } : {}) };
    const [items, total, unread] = await this.prisma.$transaction([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items: items.map(({ userId: _u, pushedAt: _p, ...n }) => n), page: q.page, pageSize: q.pageSize, total, unread };
  }

  async unreadCount(userId: string) {
    return { unread: await this.prisma.notification.count({ where: { userId, readAt: null } }) };
  }

  async markRead(userId: string, d: z.output<typeof markReadSchema>) {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, readAt: null, ...(d.ids ? { id: { in: d.ids } } : {}) },
      data: { readAt: new Date() },
    });
    return { updated: count };
  }
}

@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@Query(new ZodValidationPipe(notificationsQuerySchema)) q: z.output<typeof notificationsQuerySchema>, @CurrentUser() me: AuthUser) {
    return this.notifications.list(me.id, q);
  }

  @Get('unread-count')
  unread(@CurrentUser() me: AuthUser) {
    return this.notifications.unreadCount(me.id);
  }

  @Post('read')
  @HttpCode(200)
  read(@Body(new ZodValidationPipe(markReadSchema)) body: z.output<typeof markReadSchema>, @CurrentUser() me: AuthUser) {
    return this.notifications.markRead(me.id, body);
  }
}

@ApiTags('push')
@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Get('config')
  config() {
    return this.push.config();
  }

  @Post('subscribe')
  @HttpCode(204)
  async subscribe(@Body(new ZodValidationPipe(pushSubscribeSchema)) body: z.output<typeof pushSubscribeSchema>, @CurrentUser() me: AuthUser) {
    if (!this.push.enabled) throw new ConflictException('push_not_enabled');
    await this.push.subscribe(me.id, body);
  }

  @Post('unsubscribe')
  @HttpCode(204)
  async unsubscribe(@Body(new ZodValidationPipe(pushUnsubscribeSchema)) body: z.output<typeof pushUnsubscribeSchema>, @CurrentUser() me: AuthUser) {
    await this.push.unsubscribe(me.id, body.endpoint);
  }
}

@Global()
@Module({
  controllers: [NotificationsController, PushController],
  providers: [NotificationsService, PushService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
