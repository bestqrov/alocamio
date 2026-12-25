import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import type { z } from 'zod';
import {
  ACTIVE_BOOKING_STATUSES,
  CANCELLABLE_BOOKING_STATUSES,
  MAX_DISPUTE_PHOTOS_PER_USER,
  PHOTO_MAX_BYTES,
  redactContacts,
  type NotificationType,
  type adminBookingsQuerySchema,
  type adminDisputesQuerySchema,
  type openDisputeSchema,
  type resolveDisputeSchema,
  type reviewSchema,
} from '@alocamio/shared';
import { Prisma, type Booking, type Dispute, type PaymentMethod, type RequestStatus, type TransportRequest } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService, type AuditAction } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import type { UploadedFile } from '../storage/upload.service';
import { RequestStateService, type TransitionActor } from '../requests/request-state.service';
import { processPhoto } from '../requests/media-processing';
import { NotificationsService } from '../notifications/notifications.module';
import { PartiesService } from './parties.service';

type Tx = Prisma.TransactionClient;
/** Who the user is on this booking. A company driver may move the transport forward, but not cancel or rate. */
export type BookingRole = 'customer' | 'carrier' | 'driver';
type Locked = Booking & { request: TransportRequest; vehicle: { assignedDriverId: string | null } };

const ACTIVE = ACTIVE_BOOKING_STATUSES as readonly RequestStatus[];
const CANCELLABLE = CANCELLABLE_BOOKING_STATUSES as readonly RequestStatus[];
const clean = (s: string | null | undefined) => (s ? redactContacts(s) : null);

interface Step {
  from: RequestStatus;
  to: RequestStatus;
  data: (now: Date) => Prisma.BookingUpdateInput;
  audit: AuditAction;
  notify: NotificationType;
}
const STEPS = {
  startPickup: { from: 'BOOKED', to: 'PICKUP_PENDING', data: (now) => ({ pickupStartedAt: now }), audit: 'booking.pickup_started', notify: 'booking.pickup_started' },
  pickedUp: { from: 'PICKUP_PENDING', to: 'IN_TRANSIT', data: (now) => ({ pickedUpAt: now }), audit: 'booking.picked_up', notify: 'booking.picked_up' },
} as const satisfies Record<string, Step>;

/**
 * The transport after booking (spec §11): BOOKED → PICKUP_PENDING → IN_TRANSIT → DELIVERED_PENDING_CONFIRMATION →
 * COMPLETED, with cancellation before pickup and disputes on the way. Every step locks the request row first (the
 * same order as accepting an offer), goes through RequestStateService, is audited and notifies the other side.
 */
@Injectable()
export class DeliveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly state: RequestStateService,
    private readonly parties: PartiesService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async lock(tx: Tx, bookingId: string): Promise<Locked> {
    const ref = await tx.booking.findUnique({ where: { id: bookingId }, select: { requestId: true } });
    if (!ref) throw new NotFoundException('booking_not_found');
    await tx.$queryRaw`SELECT id FROM transport_requests WHERE id = ${ref.requestId}::uuid FOR UPDATE`;
    return tx.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { request: true, vehicle: { select: { assignedDriverId: true } } } });
  }

  async roleOf(user: AuthUser, b: Pick<Booking, 'customerId' | 'carrierUserId' | 'companyId'> & { vehicle: { assignedDriverId: string | null } }): Promise<BookingRole | null> {
    if (b.customerId === user.id) return 'customer';
    if (await this.parties.actsFor(user, b)) return 'carrier';
    if (b.companyId && b.vehicle.assignedDriverId === user.id) return 'driver';
    return null;
  }

  private async require(user: AuthUser, b: Locked, allowed: readonly BookingRole[]): Promise<BookingRole> {
    const role = await this.roleOf(user, b);
    if (!role) throw new NotFoundException('booking_not_found');
    if (!allowed.includes(role)) throw new ForbiddenException('booking_action_not_allowed');
    return role;
  }

  private actor(role: BookingRole): TransitionActor {
    return role === 'customer' ? 'customer' : 'carrier';
  }

  /** Everyone on the other side of `role` (for the carrier side: the carrier or company managers, plus the driver). */
  private async otherSide(tx: Tx, b: Locked, role: BookingRole | 'admin'): Promise<string[]> {
    const carrierSide = await this.notifications.partyUsers(tx, b, b.vehicleId);
    if (role === 'customer') return carrierSide;
    if (role === 'admin') return [b.customerId, ...carrierSide];
    return [b.customerId];
  }

  private async staff(tx: Tx): Promise<string[]> {
    const rows = await tx.userRole.findMany({ where: { role: { in: ['ADMIN', 'SUPPORT'] } }, select: { userId: true } });
    return rows.map((r) => r.userId);
  }

  /** Gives the weight back to the trip once, when a booking ends without delivery. */
  private async releaseTrip(tx: Tx, b: Booking): Promise<void> {
    if (!b.tripId || b.reservedKg <= 0) return;
    await tx.$executeRaw`UPDATE trips SET reserved_kg = reserved_kg - ${b.reservedKg}, updated_at = now() WHERE id = ${b.tripId}::uuid AND reserved_kg >= ${b.reservedKg}`;
  }

  private payload(b: Locked, extra: Record<string, string | number | null> = {}) {
    return { bookingId: b.id, requestId: b.requestId, ...extra };
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  private async step(user: AuthUser, ip: string | null, bookingId: string, s: Step, extra: Prisma.BookingUpdateInput = {}) {
    await this.prisma.$transaction(async (tx) => {
      const b = await this.lock(tx, bookingId);
      const role = await this.require(user, b, ['carrier', 'driver']);
      if (b.request.status !== s.from) throw new ConflictException('invalid_status_transition');
      await this.state.transition(tx, { requestId: b.requestId, from: s.from, to: s.to, actor: this.actor(role), actorId: user.id });
      await tx.booking.update({ where: { id: b.id }, data: { ...s.data(new Date()), ...extra } });
      await this.audit.log({ action: s.audit, actorId: user.id, entityType: 'booking', entityId: b.id, metadata: { as: role }, ip }, tx);
      await this.notifications.notify(tx, await this.otherSide(tx, b, role), s.notify, this.payload(b), user.id);
    });
  }

  startPickup(user: AuthUser, ip: string | null, id: string) {
    return this.step(user, ip, id, STEPS.startPickup);
  }

  pickedUp(user: AuthUser, ip: string | null, id: string) {
    return this.step(user, ip, id, STEPS.pickedUp);
  }

  delivered(user: AuthUser, ip: string | null, id: string, note: string | null) {
    return this.step(
      user,
      ip,
      id,
      { from: 'IN_TRANSIT', to: 'DELIVERED_PENDING_CONFIRMATION', data: (now) => ({ deliveredAt: now }), audit: 'booking.delivered', notify: 'booking.delivered' },
      { deliveryNote: clean(note) },
    );
  }

  /** The customer's receipt confirmation closes the transport. The carrier's "delivered" alone never does. */
  async confirmReceipt(user: AuthUser, ip: string | null, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const b = await this.lock(tx, id);
      await this.require(user, b, ['customer']);
      if (b.request.status !== 'DELIVERED_PENDING_CONFIRMATION') throw new ConflictException('invalid_status_transition');
      await this.state.transition(tx, { requestId: b.requestId, from: 'DELIVERED_PENDING_CONFIRMATION', to: 'COMPLETED', actor: 'customer', actorId: user.id });
      await tx.booking.update({ where: { id: b.id }, data: { completedAt: new Date() } });
      await this.audit.log({ action: 'booking.completed', actorId: user.id, entityType: 'booking', entityId: b.id, ip }, tx);
      await this.notifications.notify(tx, await this.otherSide(tx, b, 'customer'), 'booking.completed', this.payload(b), user.id);
    });
  }

  /** Before pickup either side may cancel, with a reason. After pickup, problems go through a dispute. */
  async cancel(user: AuthUser, ip: string | null, id: string, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      const b = await this.lock(tx, id);
      const role = await this.require(user, b, ['customer', 'carrier']);
      if (!CANCELLABLE.includes(b.request.status)) throw new ConflictException('booking_not_cancellable');
      const now = new Date();
      const text = clean(reason)!;
      await this.state.transition(tx, {
        requestId: b.requestId,
        from: CANCELLABLE,
        to: 'CANCELLED',
        actor: this.actor(role),
        actorId: user.id,
        reason: text,
        data: { cancelledAt: now, cancelReason: text },
      });
      await tx.booking.update({
        where: { id: b.id },
        data: { cancelledAt: now, cancelReason: text, cancelledById: user.id, ...(b.paymentStatus === 'PENDING' ? { paymentStatus: 'NOT_REQUIRED' } : {}) },
      });
      await this.releaseTrip(tx, b);
      await this.audit.log({ action: 'booking.cancelled', actorId: user.id, entityType: 'booking', entityId: b.id, metadata: { as: role, from: b.request.status }, ip }, tx);
      await this.notifications.notify(tx, await this.otherSide(tx, b, role), 'booking.cancelled', this.payload(b), user.id);
    });
  }

  /** The carrier side declares how it was paid. This is a declaration, not a proof (spec §10). */
  async reportPayment(user: AuthUser, ip: string | null, id: string, method: PaymentMethod) {
    await this.prisma.$transaction(async (tx) => {
      const b = await this.lock(tx, id);
      const role = await this.require(user, b, ['carrier', 'driver']);
      if (!['IN_TRANSIT', 'DELIVERED_PENDING_CONFIRMATION', 'COMPLETED', 'DISPUTED'].includes(b.request.status)) throw new ConflictException('payment_report_too_early');
      if (b.paymentStatus !== 'PENDING') throw new ConflictException('payment_already_reported');
      await tx.booking.update({
        where: { id: b.id },
        data: { paymentMethod: method, paymentStatus: method === 'CASH' ? 'CASH_REPORTED' : 'PAID', paymentReportedAt: new Date(), paymentReportedById: user.id },
      });
      await this.audit.log({ action: 'booking.payment_reported', actorId: user.id, entityType: 'booking', entityId: b.id, metadata: { method, as: role }, ip }, tx);
      await this.notifications.notify(tx, [b.customerId], 'booking.payment_reported', this.payload(b, { method }), user.id);
    });
  }

  // ---------------------------------------------------------------------------
  // Disputes
  // ---------------------------------------------------------------------------

  async openDispute(user: AuthUser, ip: string | null, bookingId: string, d: z.output<typeof openDisputeSchema>) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const b = await this.lock(tx, bookingId);
        const role = await this.require(user, b, ['customer', 'carrier']);
        const from = b.request.status;
        if (!ACTIVE.includes(from)) throw new ConflictException('dispute_not_allowed');
        await this.state.transition(tx, { requestId: b.requestId, from, to: 'DISPUTED', actor: this.actor(role), actorId: user.id, reason: d.reason });
        const dispute = await tx.dispute.create({
          data: { bookingId: b.id, openedById: user.id, openedBySide: role === 'customer' ? 'CUSTOMER' : 'CARRIER', reason: d.reason, description: clean(d.description)!, previousStatus: from },
        });
        await this.audit.log({ action: 'dispute.opened', actorId: user.id, entityType: 'dispute', entityId: dispute.id, metadata: { bookingId: b.id, reason: d.reason, from }, ip }, tx);
        const payload = this.payload(b, { disputeId: dispute.id, reason: d.reason });
        await this.notifications.notify(tx, [...(await this.otherSide(tx, b, role)), ...(await this.staff(tx))], 'dispute.opened', payload, user.id);
        return { id: dispute.id };
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('dispute_already_open');
      throw e;
    }
  }

  private async disputeFor(user: AuthUser, disputeId: string) {
    const d = await this.prisma.dispute.findUnique({ where: { id: disputeId }, include: { booking: { include: { vehicle: { select: { assignedDriverId: true } } } } } });
    if (!d) throw new NotFoundException('dispute_not_found');
    const staff = user.roles.includes('ADMIN') || user.roles.includes('SUPPORT');
    const role = await this.roleOf(user, d.booking);
    if (!role && !staff) throw new NotFoundException('dispute_not_found');
    return { d, role, staff };
  }

  /** Evidence photos from either side, re-encoded (metadata and GPS stripped). */
  async addDisputePhoto(user: AuthUser, ip: string | null, disputeId: string, file?: UploadedFile) {
    const { d, role } = await this.disputeFor(user, disputeId);
    if (!role) throw new ForbiddenException('booking_action_not_allowed');
    if (d.status !== 'OPEN') throw new ConflictException('dispute_closed');
    if (!file || file.size === 0) throw new BadRequestException('file_required');
    if (file.size > PHOTO_MAX_BYTES) throw new PayloadTooLargeException('file_too_large');
    const photo = await processPhoto(file.buffer);
    if (!photo) throw new BadRequestException('file_type_not_allowed');
    const { key, sha256 } = await this.storage.put('dispute-files', 'webp', photo.main);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM disputes WHERE id = ${disputeId}::uuid FOR UPDATE`;
        const fresh = await tx.dispute.findUniqueOrThrow({ where: { id: disputeId }, select: { status: true } });
        if (fresh.status !== 'OPEN') throw new ConflictException('dispute_closed');
        const count = await tx.disputeAttachment.count({ where: { disputeId, uploaderId: user.id } });
        if (count >= MAX_DISPUTE_PHOTOS_PER_USER) throw new ConflictException('too_many_photos');
        const a = await tx.disputeAttachment.create({ data: { disputeId, uploaderId: user.id, storageKey: key, mimeType: 'image/webp', sizeBytes: photo.main.length, sha256 } });
        await this.audit.log({ action: 'dispute.attachment_added', actorId: user.id, entityType: 'dispute', entityId: disputeId, metadata: { attachmentId: a.id }, ip }, tx);
        return { id: a.id };
      });
    } catch (e) {
      await this.storage.delete(key).catch(() => undefined);
      throw e;
    }
  }

  private disputeView(d: Dispute & { attachments: { id: string; uploaderId: string; storageKey: string; mimeType: string; createdAt: Date }[] }, viewerId: string) {
    return {
      id: d.id,
      bookingId: d.bookingId,
      openedBySide: d.openedBySide,
      openedByMe: d.openedById === viewerId,
      reason: d.reason,
      description: d.description,
      previousStatus: d.previousStatus,
      status: d.status,
      outcome: d.outcome,
      resolutionNote: d.resolutionNote,
      resolvedAt: d.resolvedAt,
      createdAt: d.createdAt,
      attachments: d.attachments.map((a) => ({
        id: a.id,
        mine: a.uploaderId === viewerId,
        url: `/api/v1/files/${this.storage.sign({ key: a.storageKey, mime: a.mimeType, filename: 'evidence.webp' }).token}`,
        createdAt: a.createdAt,
      })),
    };
  }

  async getDispute(user: AuthUser, disputeId: string) {
    await this.disputeFor(user, disputeId);
    const d = await this.prisma.dispute.findUniqueOrThrow({ where: { id: disputeId }, include: { attachments: { orderBy: { createdAt: 'asc' } } } });
    return this.disputeView(d, user.id);
  }

  async disputesForBooking(user: AuthUser, bookingId: string) {
    const rows = await this.prisma.dispute.findMany({ where: { bookingId }, include: { attachments: { orderBy: { createdAt: 'asc' } } }, orderBy: { createdAt: 'desc' } });
    return rows.map((d) => this.disputeView(d, user.id));
  }

  /** Admin decision: the transport is treated as completed, or as cancelled (capacity released). */
  async resolveDispute(admin: AuthUser, ip: string | null, disputeId: string, r: z.output<typeof resolveDisputeSchema>) {
    await this.prisma.$transaction(async (tx) => {
      const ref = await tx.dispute.findUnique({ where: { id: disputeId }, select: { bookingId: true } });
      if (!ref) throw new NotFoundException('dispute_not_found');
      const b = await this.lock(tx, ref.bookingId);
      const d = await tx.dispute.findUniqueOrThrow({ where: { id: disputeId } });
      if (d.status !== 'OPEN') throw new ConflictException('dispute_closed');
      const now = new Date();
      const note = r.note;
      await this.state.transition(tx, {
        requestId: b.requestId,
        from: 'DISPUTED',
        to: r.outcome,
        actor: 'admin',
        actorId: admin.id,
        reason: note,
        data: r.outcome === 'CANCELLED' ? { cancelledAt: now, cancelReason: note } : {},
      });
      await tx.dispute.update({ where: { id: d.id }, data: { status: 'RESOLVED', outcome: r.outcome, resolutionNote: note, resolvedById: admin.id, resolvedAt: now } });
      if (r.outcome === 'COMPLETED') {
        await tx.booking.update({ where: { id: b.id }, data: { completedAt: now } });
      } else {
        await tx.booking.update({ where: { id: b.id }, data: { cancelledAt: now, cancelReason: note, cancelledById: admin.id } });
        await this.releaseTrip(tx, b);
      }
      await this.audit.log({ action: 'dispute.resolved', actorId: admin.id, entityType: 'dispute', entityId: d.id, metadata: { outcome: r.outcome, bookingId: b.id }, ip }, tx);
      await this.notifications.notify(tx, await this.otherSide(tx, b, 'admin'), 'dispute.resolved', this.payload(b, { disputeId: d.id, outcome: r.outcome }), admin.id);
    });
    return this.getDispute(admin, disputeId);
  }

  // ---------------------------------------------------------------------------
  // Reviews
  // ---------------------------------------------------------------------------

  /** One rating per side, only once the transport is completed. Drivers do not rate on the company's behalf. */
  async review(user: AuthUser, ip: string | null, bookingId: string, d: z.output<typeof reviewSchema>) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const b = await this.lock(tx, bookingId);
        const role = await this.require(user, b, ['customer', 'carrier']);
        if (b.request.status !== 'COMPLETED') throw new ConflictException('review_not_allowed');
        const target = role === 'customer' ? (b.companyId ? { targetCompanyId: b.companyId } : { targetUserId: b.carrierUserId! }) : { targetUserId: b.customerId };
        const review = await tx.review.create({
          data: { bookingId: b.id, authorId: user.id, authorSide: role === 'customer' ? 'CUSTOMER' : 'CARRIER', ...target, rating: d.rating, comment: clean(d.comment) },
        });
        await this.audit.log({ action: 'review.created', actorId: user.id, entityType: 'booking', entityId: b.id, metadata: { rating: d.rating }, ip }, tx);
        await this.notifications.notify(tx, await this.otherSide(tx, b, role), 'review.received', this.payload(b, { rating: d.rating }), user.id);
        return { id: review.id, rating: review.rating, comment: review.comment };
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('already_reviewed');
      throw e;
    }
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async adminDisputes(q: z.output<typeof adminDisputesQuerySchema>) {
    const where: Prisma.DisputeWhereInput = q.status ? { status: q.status } : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.dispute.findMany({
        where,
        include: { booking: { include: { request: { include: { pickupCity: true, dropoffCity: true } } } } },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.dispute.count({ where }),
    ]);
    return {
      items: rows.map((d) => ({
        id: d.id,
        bookingId: d.bookingId,
        reason: d.reason,
        status: d.status,
        outcome: d.outcome,
        openedBySide: d.openedBySide,
        createdAt: d.createdAt,
        route: { from: d.booking.request.pickupCity, to: d.booking.request.dropoffCity },
        agreedPriceCentimes: d.booking.agreedPriceCentimes,
      })),
      page: q.page,
      pageSize: q.pageSize,
      total,
    };
  }

  async adminBookings(q: z.output<typeof adminBookingsQuerySchema>) {
    const where: Prisma.BookingWhereInput = q.status ? { request: { status: q.status } } : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.booking.findMany({
        where,
        include: { request: { include: { pickupCity: true, dropoffCity: true } }, customer: { select: { fullName: true } }, carrier: { select: { fullName: true } }, company: { select: { legalName: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.booking.count({ where }),
    ]);
    return {
      items: rows.map((b) => ({
        id: b.id,
        status: b.request.status,
        route: { from: b.request.pickupCity, to: b.request.dropoffCity },
        pickupDate: b.request.pickupDate,
        agreedPriceCentimes: b.agreedPriceCentimes,
        paymentStatus: b.paymentStatus,
        customer: b.customer.fullName,
        carrier: b.company?.legalName ?? b.carrier?.fullName ?? '—',
        createdAt: b.createdAt,
      })),
      page: q.page,
      pageSize: q.pageSize,
      total,
    };
  }

  private async pendingVerifications() {
    const [carriers, companies, vehicles, vehicleDocuments, accountDocuments] = await Promise.all([
      this.prisma.carrierProfile.count({ where: { status: 'PENDING' } }),
      this.prisma.company.count({ where: { status: 'PENDING' } }),
      this.prisma.vehicle.count({ where: { status: 'PENDING_VERIFICATION' } }),
      this.prisma.vehicleDocument.count({ where: { status: 'PENDING' } }),
      this.prisma.accountDocument.count({ where: { status: 'PENDING' } }),
    ]);
    return { carriers, companies, vehicles, vehicleDocuments, accountDocuments };
  }

  /** Pilot indicators of spec §20, from live data. Amounts are agreed prices; the platform does not hold the money. */
  async stats() {
    const [users, roles, requests, offers, bookings, payments, disputes, completed, firstOffer, pendingReviews] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.userRole.groupBy({ by: ['role'], _count: { _all: true } }),
      this.prisma.transportRequest.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.offer.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.booking.count(),
      this.prisma.booking.groupBy({ by: ['paymentStatus'], _count: { _all: true } }),
      this.prisma.dispute.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.booking.aggregate({ where: { request: { status: 'COMPLETED' } }, _sum: { agreedPriceCentimes: true }, _count: { _all: true } }),
      this.prisma.$queryRaw<{ with_offer: bigint; published: bigint; avg_hours: number | null }[]>`
        WITH firsts AS (
          SELECT r.id, r.published_at, MIN(o.created_at) AS first_offer
          FROM transport_requests r LEFT JOIN offers o ON o.request_id = r.id
          WHERE r.published_at IS NOT NULL GROUP BY r.id, r.published_at
        )
        SELECT COUNT(*) FILTER (WHERE first_offer IS NOT NULL) AS with_offer, COUNT(*) AS published,
               AVG(EXTRACT(EPOCH FROM (first_offer - published_at)) / 3600) FILTER (WHERE first_offer IS NOT NULL) AS avg_hours
        FROM firsts`,
      this.pendingVerifications(),
    ]);
    const count = <T extends string>(rows: { _count: { _all: number } }[], key: (r: never) => T) =>
      Object.fromEntries(rows.map((r) => [key(r as never), r._count._all])) as Record<T, number>;
    const f = firstOffer[0];
    return {
      users: { total: users, byRole: count(roles, (r: { role: string }) => r.role) },
      requests: count(requests, (r: { status: string }) => r.status),
      offers: count(offers, (r: { status: string }) => r.status),
      bookings: { total: bookings, completed: completed._count._all, completedValueCentimes: completed._sum.agreedPriceCentimes ?? 0 },
      payments: count(payments, (r: { paymentStatus: string }) => r.paymentStatus),
      disputes: count(disputes, (r: { status: string }) => r.status),
      pilot: {
        publishedRequests: Number(f?.published ?? 0),
        withOffer: Number(f?.with_offer ?? 0),
        avgHoursToFirstOffer: f?.avg_hours == null ? null : Math.round(Number(f.avg_hours) * 10) / 10,
      },
      pendingVerifications: pendingReviews,
    };
  }
}
