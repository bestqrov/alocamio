import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { z } from 'zod';
import {
  AUDIO_MAX_BYTES,
  CHAT_OPEN_DAYS_AFTER_END,
  MAX_MESSAGES_PER_MINUTE,
  MAX_UNANSWERED_MESSAGES,
  OPEN_REQUEST_STATUSES,
  moroccoToday,
  redactMessage,
  type Pagination,
  type reportConversationSchema,
} from '@alocamio/shared';
import type { BookingSide, City, Message, Prisma, RequestStatus } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { ENV, Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.module';
import { PartiesService } from '../offers/parties.service';
import { isoDate } from '../offers/trips.service';
import { StorageService } from '../storage/storage.service';
import type { UploadedFile } from '../storage/upload.service';
import { checkAudio } from '../voice/audio';

const DAY = 86_400_000;
const PAGE = 50;
const SWEEP_EVERY_MS = 60 * 60_000;
const OPEN = OPEN_REQUEST_STATUSES as readonly RequestStatus[];

const INCLUDE = {
  request: { include: { pickupCity: true, dropoffCity: true, customer: { select: { fullName: true } } } },
  vehicle: { select: { id: true, category: true, assignedDriverId: true } },
  carrier: { select: { fullName: true, carrierProfile: { select: { displayName: true } } } },
  company: { select: { legalName: true, tradeName: true } },
  booking: { select: { id: true, completedAt: true, cancelledAt: true } },
} as const satisfies Prisma.OfferInclude;
type Conversation = Prisma.OfferGetPayload<{ include: typeof INCLUDE }>;

const city = (c: City | null) => (c ? { id: c.id, slug: c.slug, nameAr: c.nameAr, nameFr: c.nameFr } : null);
const other = (s: BookingSide): BookingSide => (s === 'CUSTOMER' ? 'CARRIER' : 'CUSTOMER');

/**
 * Conversation between a customer and one carrier. It exists once that carrier has made an offer, so nobody can write
 * to a customer out of the blue. Until there is a booking, contact details are removed before storage and recordings
 * are refused, because a number said aloud cannot be hidden. Staff read a conversation only through a report.
 */
@Injectable()
export class MessagesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(MessagesService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly parties: PartiesService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      this.sweep().catch((e: Error) => this.log.warn(`message sweep failed: ${e.message}`));
    }, SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------------------------------------------------------------------------
  // Who may see and write
  // ---------------------------------------------------------------------------

  private async open(user: AuthUser, offerId: string): Promise<{ c: Conversation; side: BookingSide }> {
    const c = await this.prisma.offer.findUnique({ where: { id: offerId }, include: INCLUDE });
    const side = c && (await this.sideOf(user, c));
    if (!c || !side) throw new NotFoundException('conversation_not_found');
    return { c, side };
  }

  private async sideOf(user: AuthUser, c: Conversation): Promise<BookingSide | null> {
    if (c.request.customerId === user.id) return 'CUSTOMER';
    if (await this.parties.actsFor(user, c)) return 'CARRIER';
    // As for the booking itself: a company driver joins once there is a transport to run.
    if (c.booking && c.companyId && c.vehicle.assignedDriverId === user.id) return 'CARRIER';
    return null;
  }

  private canWrite(c: Conversation, now = Date.now()): boolean {
    if (c.booking) {
      const end = c.booking.completedAt ?? c.booking.cancelledAt;
      return !end || end.getTime() + CHAT_OPEN_DAYS_AFTER_END * DAY > now;
    }
    // An offer past its validity can still be renewed, so it can still be discussed.
    const lastDay = c.request.pickupDate ? isoDate(new Date(c.request.pickupDate.getTime() + c.request.flexibleDays * DAY)) : null;
    return c.status === 'PENDING' && OPEN.includes(c.request.status) && !!lastDay && lastDay >= moroccoToday();
  }

  // ---------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------

  private counterpart(c: Conversation, side: BookingSide): string | null {
    // The customer's name is shown to the carrier only from the booking on, like everywhere else.
    if (side === 'CARRIER') return c.booking ? c.request.customer.fullName : null;
    if (c.company) return c.company.tradeName ?? c.company.legalName;
    return c.carrier?.carrierProfile?.displayName ?? c.carrier?.fullName ?? null;
  }

  private head(c: Conversation, side: BookingSide) {
    return {
      offerId: c.id,
      requestId: c.requestId,
      bookingId: c.booking?.id ?? null,
      as: side,
      counterpart: this.counterpart(c, side),
      pickupCity: city(c.request.pickupCity),
      dropoffCity: city(c.request.dropoffCity),
      pickupDate: c.request.pickupDate ? isoDate(c.request.pickupDate) : null,
      priceCentimes: c.priceCentimes,
      vehicleCategory: c.vehicle.category,
      canWrite: this.canWrite(c),
      /** False until the booking: contact details are hidden and recordings refused. */
      contactsAllowed: !!c.booking,
    };
  }

  private messageView(m: Message, userId: string) {
    return {
      id: m.id,
      side: m.side,
      mine: m.senderId === userId,
      text: m.text,
      redacted: m.redacted,
      audio: m.audioKey ? { durationSec: m.durationSec } : null,
      createdAt: m.createdAt,
    };
  }

  /** The latest messages, oldest first. */
  private async page(offerId: string, userId: string, before?: string) {
    let where: Prisma.MessageWhereInput = { offerId };
    if (before) {
      const m = await this.prisma.message.findFirst({ where: { id: before, offerId }, select: { id: true, createdAt: true } });
      if (!m) throw new NotFoundException('message_not_found');
      where = { offerId, OR: [{ createdAt: { lt: m.createdAt } }, { createdAt: m.createdAt, id: { lt: m.id } }] };
    }
    const rows = await this.prisma.message.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: PAGE + 1 });
    return { items: rows.slice(0, PAGE).reverse().map((m) => this.messageView(m, userId)), hasMore: rows.length > PAGE };
  }

  async get(user: AuthUser, offerId: string, before?: string) {
    const { c, side } = await this.open(user, offerId);
    const [page, reported] = await Promise.all([
      this.page(offerId, user.id, before),
      this.prisma.messageReport.count({ where: { offerId, reporterId: user.id, resolvedAt: null } }),
    ]);
    return { ...this.head(c, side), reported: reported > 0, retentionDays: this.env.CHAT_RETENTION_DAYS, ...page };
  }

  /** Offers whose conversation this person belongs to. */
  private async mineWhere(user: AuthUser): Promise<Prisma.OfferWhereInput> {
    const { OR } = await this.parties.scope(user);
    return { OR: [{ request: { customerId: user.id } }, ...OR, { companyId: { not: null }, booking: { isNot: null }, vehicle: { assignedDriverId: user.id } }] };
  }

  private async unreadByOffer(user: AuthUser): Promise<Map<string, number>> {
    // Only recent activity can be unread in practice; retention bounds the rest.
    const offers = await this.prisma.offer.findMany({
      where: { AND: [await this.mineWhere(user), { messages: { some: { senderId: { not: user.id } } } }] },
      select: { id: true, request: { select: { customerId: true } }, messageReads: { where: { userId: user.id }, select: { readAt: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    if (!offers.length) return new Map();
    const rows = await this.prisma.message.groupBy({
      by: ['offerId'],
      where: {
        OR: offers.map((o) => ({
          offerId: o.id,
          side: o.request.customerId === user.id ? ('CARRIER' as const) : ('CUSTOMER' as const),
          ...(o.messageReads[0] ? { createdAt: { gt: o.messageReads[0].readAt } } : {}),
        })),
      },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.offerId, r._count._all]));
  }

  async unread(user: AuthUser) {
    const map = await this.unreadByOffer(user);
    return { total: [...map.values()].reduce((a, b) => a + b, 0), byOffer: Object.fromEntries(map) };
  }

  async list(user: AuthUser, p: Pagination) {
    const where: Prisma.OfferWhereInput = { AND: [await this.mineWhere(user), { messages: { some: {} } }] };
    const [latest, total, unread] = await Promise.all([
      // Ordered by last message, which Prisma cannot express as a sort on the offer.
      this.prisma.message.groupBy({ by: ['offerId'], where: { offer: where }, _max: { createdAt: true }, orderBy: { _max: { createdAt: 'desc' } }, skip: (p.page - 1) * p.pageSize, take: p.pageSize }),
      this.prisma.offer.count({ where }),
      this.unreadByOffer(user),
    ]);
    const offers = await this.prisma.offer.findMany({ where: { id: { in: latest.map((l) => l.offerId) } }, include: { ...INCLUDE, messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } } });
    const items = latest.flatMap(({ offerId }) => {
      const o = offers.find((x) => x.id === offerId);
      if (!o?.messages[0]) return [];
      const side: BookingSide = o.request.customerId === user.id ? 'CUSTOMER' : 'CARRIER';
      return [{ ...this.head(o, side), last: this.messageView(o.messages[0], user.id), unread: unread.get(offerId) ?? 0 }];
    });
    return { items, page: p.page, pageSize: p.pageSize, total };
  }

  /** Read up to the last message on screen, so one that arrives meanwhile stays unread. */
  async markRead(user: AuthUser, offerId: string, messageId: string): Promise<void> {
    await this.open(user, offerId);
    const m = await this.prisma.message.findFirst({ where: { id: messageId, offerId }, select: { createdAt: true } });
    if (!m) throw new NotFoundException('message_not_found');
    const key = { offerId, userId: user.id };
    const seen = await this.prisma.conversationRead.findUnique({ where: { offerId_userId: key } });
    if (!seen || seen.readAt < m.createdAt) {
      await this.prisma.conversationRead.upsert({ where: { offerId_userId: key }, create: { ...key, readAt: m.createdAt }, update: { readAt: m.createdAt } });
    }
    await this.prisma.notification.updateMany({ where: this.waitingNotice(offerId, [user.id]), data: { readAt: new Date() } });
  }

  // ---------------------------------------------------------------------------
  // Writing
  // ---------------------------------------------------------------------------

  private waitingNotice(offerId: string, userIds: string[]): Prisma.NotificationWhereInput {
    return { userId: { in: userIds }, type: 'message.received', readAt: null, data: { path: ['conversationId'], equals: offerId } };
  }

  private async assertPace(user: AuthUser, c: Conversation, side: BookingSide): Promise<void> {
    const lastMinute = await this.prisma.message.count({ where: { senderId: user.id, createdAt: { gt: new Date(Date.now() - 60_000) } } });
    if (lastMinute >= MAX_MESSAGES_PER_MINUTE) throw new HttpException('rate_limited', HttpStatus.TOO_MANY_REQUESTS);
    if (c.booking) return;
    const recent = await this.prisma.message.findMany({ where: { offerId: c.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: MAX_UNANSWERED_MESSAGES, select: { side: true } });
    if (recent.length === MAX_UNANSWERED_MESSAGES && recent.every((m) => m.side === side)) throw new ConflictException('wait_for_reply');
  }

  private async deliver(user: AuthUser, c: Conversation, side: BookingSide, data: Pick<Prisma.MessageUncheckedCreateInput, 'text' | 'redacted' | 'audioKey' | 'audioMime' | 'audioBytes' | 'durationSec'>) {
    const m = await this.prisma.$transaction(async (tx) => {
      const created = await tx.message.create({ data: { ...data, offerId: c.id, senderId: user.id, side } });
      const to = other(side) === 'CUSTOMER' ? [c.request.customerId] : await this.notifications.partyUsers(tx, c, c.booking ? c.vehicleId : undefined);
      // One notice per conversation until it is read, not one per message.
      const waiting = await tx.notification.findMany({ where: this.waitingNotice(c.id, to), select: { userId: true } });
      const told = new Set(waiting.map((n) => n.userId));
      await this.notifications.notify(tx, to.filter((id) => !told.has(id)), 'message.received', { conversationId: c.id }, user.id);
      return created;
    });
    return this.messageView(m, user.id);
  }

  async sendText(user: AuthUser, offerId: string, text: string) {
    const { c, side } = await this.open(user, offerId);
    if (!this.canWrite(c)) throw new ConflictException('conversation_closed');
    await this.assertPace(user, c, side);
    let delivered = text;
    if (!c.booking) {
      const previous = await this.prisma.message.findMany({ where: { offerId, senderId: user.id, text: { not: null } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 6, select: { text: true } });
      delivered = redactMessage(text, previous.map((p) => p.text!).reverse());
    }
    return this.deliver(user, c, side, { text: delivered, redacted: delivered !== text });
  }

  async sendVoice(user: AuthUser, offerId: string, reportedSeconds: number | undefined, file?: UploadedFile) {
    const { c, side } = await this.open(user, offerId);
    if (!this.canWrite(c)) throw new ConflictException('conversation_closed');
    if (!c.booking) throw new ConflictException('voice_after_booking');
    if (!file || file.size === 0) throw new BadRequestException('file_required');
    if (file.size > AUDIO_MAX_BYTES) throw new PayloadTooLargeException('file_too_large');
    const audio = checkAudio(file.buffer, reportedSeconds);
    if ('error' in audio) throw new BadRequestException(audio.error);
    await this.assertPace(user, c, side);
    const { key } = await this.storage.put('chat-voice', audio.ext, audio.data);
    try {
      return await this.deliver(user, c, side, { audioKey: key, audioMime: audio.mime, audioBytes: audio.data.length, durationSec: audio.durationSec });
    } catch (e) {
      await this.storage.delete(key).catch(() => undefined);
      throw e;
    }
  }

  private async signedAudio(offerId: string, messageId: string) {
    const m = await this.prisma.message.findFirst({ where: { id: messageId, offerId } });
    if (!m?.audioKey || !m.audioMime) throw new NotFoundException('audio_not_found');
    const { token, expiresAt } = this.storage.sign({ key: m.audioKey, mime: m.audioMime, filename: `voice.${m.audioKey.split('.').pop()}` });
    return { url: `/api/v1/files/${token}`, expiresAt };
  }

  async audio(user: AuthUser, offerId: string, messageId: string) {
    await this.open(user, offerId);
    return this.signedAudio(offerId, messageId);
  }

  // ---------------------------------------------------------------------------
  // Reports
  // ---------------------------------------------------------------------------

  async report(user: AuthUser, ip: string | null, offerId: string, d: z.output<typeof reportConversationSchema>): Promise<void> {
    const { side } = await this.open(user, offerId);
    if (!(await this.prisma.message.count({ where: { offerId, side: other(side) } }))) throw new ConflictException('nothing_to_report');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM offers WHERE id = ${offerId}::uuid FOR UPDATE`;
      if (await tx.messageReport.count({ where: { offerId, reporterId: user.id, resolvedAt: null } })) throw new ConflictException('already_reported');
      const r = await tx.messageReport.create({ data: { offerId, reporterId: user.id, side, reason: d.reason, note: d.note || null } });
      await this.audit.log({ action: 'message.reported', actorId: user.id, entityType: 'message_report', entityId: r.id, metadata: { offerId, reason: d.reason }, ip }, tx);
    });
  }

  async reports(p: Pagination, open: boolean) {
    const where: Prisma.MessageReportWhereInput = { resolvedAt: open ? null : { not: null } };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.messageReport.findMany({ where, orderBy: { createdAt: open ? 'asc' : 'desc' }, skip: (p.page - 1) * p.pageSize, take: p.pageSize, include: { reporter: { select: { fullName: true } } } }),
      this.prisma.messageReport.count({ where }),
    ]);
    const items = rows.map((r) => ({ id: r.id, reason: r.reason, note: r.note, side: r.side, reporter: r.reporter.fullName, createdAt: r.createdAt, resolvedAt: r.resolvedAt, resolutionNote: r.resolutionNote }));
    return { items, page: p.page, pageSize: p.pageSize, total };
  }

  /** The reported conversation. Every opening is written to the audit log. */
  async reportDetail(staff: AuthUser, ip: string | null, id: string) {
    const r = await this.prisma.messageReport.findUnique({ where: { id }, include: { offer: { include: INCLUDE } } });
    if (!r) throw new NotFoundException('report_not_found');
    const messages = await this.prisma.message.findMany({ where: { offerId: r.offerId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 200, include: { sender: { select: { id: true, fullName: true } } } });
    await this.audit.log({ action: 'admin.conversation.accessed', actorId: staff.id, entityType: 'message_report', entityId: id, metadata: { offerId: r.offerId }, ip });
    return {
      id: r.id,
      reason: r.reason,
      note: r.note,
      side: r.side,
      createdAt: r.createdAt,
      resolvedAt: r.resolvedAt,
      resolutionNote: r.resolutionNote,
      requestId: r.offer.requestId,
      bookingId: r.offer.booking?.id ?? null,
      messages: messages.reverse().map((m) => ({ ...this.messageView(m, staff.id), senderId: m.sender.id, sender: m.sender.fullName })),
    };
  }

  async reportAudio(id: string, messageId: string) {
    const r = await this.prisma.messageReport.findUnique({ where: { id }, select: { offerId: true } });
    if (!r) throw new NotFoundException('report_not_found');
    return this.signedAudio(r.offerId, messageId);
  }

  async resolveReport(staff: AuthUser, ip: string | null, id: string, note: string): Promise<void> {
    const done = await this.prisma.messageReport.updateMany({ where: { id, resolvedAt: null }, data: { resolvedAt: new Date(), resolvedById: staff.id, resolutionNote: note } });
    if (!done.count) throw new ConflictException('report_already_resolved');
    await this.audit.log({ action: 'admin.message_report.resolved', actorId: staff.id, entityType: 'message_report', entityId: id, metadata: { note }, ip });
  }

  // ---------------------------------------------------------------------------
  // Retention
  // ---------------------------------------------------------------------------

  /** Deletes conversations silent for CHAT_RETENTION_DAYS, unless a transport, a dispute or a report is still open. */
  async sweep(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - this.env.CHAT_RETENTION_DAYS * DAY);
    const offers = await this.prisma.offer.findMany({
      where: {
        messages: { some: {}, none: { createdAt: { gte: cutoff } } },
        messageReports: { none: { resolvedAt: null } },
        OR: [{ booking: null }, { booking: { OR: [{ completedAt: { not: null } }, { cancelledAt: { not: null } }], disputes: { none: { status: 'OPEN' } } } }],
      },
      select: { id: true, messages: { where: { audioKey: { not: null } }, select: { audioKey: true } } },
      take: 200,
    });
    let deleted = 0;
    for (const o of offers) {
      const r = await this.prisma.message.deleteMany({ where: { offerId: o.id, createdAt: { lt: cutoff } } });
      deleted += r.count;
      for (const m of o.messages) await this.storage.delete(m.audioKey!).catch(() => undefined);
      await this.prisma.conversationRead.deleteMany({ where: { offerId: o.id } });
    }
    return deleted;
  }
}
