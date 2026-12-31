import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { z } from 'zod';
import {
  OPEN_REQUEST_STATUSES,
  availabilityProblems,
  cargoFit,
  geoKm,
  moroccoToday,
  redactContacts,
  tripProblems,
  type Pagination,
  type counterOfferSchema,
  type createOfferSchema,
  type reviseOfferSchema,
  type FitProblem,
} from '@alocamio/shared';
import { Prisma, type CargoItem, type MovingDetails, type City, type Offer, type OfferEvent, type OfferStatus, type RequestStatus, type TransportRequest, type Vehicle } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestStateService } from '../requests/request-state.service';
import { NotificationsService } from '../notifications/notifications.module';
import { PartiesService, partyOf } from './parties.service';
import { reserveOnTrip, roomOnTrip } from './capacity';
import { isExpired, isoDate } from './trips.service';

type CreateOffer = z.output<typeof createOfferSchema>;
type ReviseOffer = z.output<typeof reviseOfferSchema>;
type CounterOffer = z.output<typeof counterOfferSchema>;
type Tx = Prisma.TransactionClient;
type RequestWithItems = TransportRequest & { items: CargoItem[]; moving: MovingDetails | null };

const HOUR = 3_600_000;
const OPEN = OPEN_REQUEST_STATUSES as readonly RequestStatus[];
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const clean = (s: string | null | undefined) => (s ? redactContacts(s) : null);

const OFFER_INCLUDE = {
  vehicle: true,
  trip: { include: { origin: true, destination: true } },
  carrier: { select: { fullName: true, carrierProfile: { select: { displayName: true, status: true } } } },
  company: { select: { legalName: true, tradeName: true, status: true } },
  events: { orderBy: { createdAt: 'asc' } },
  request: { include: { pickupCity: true, dropoffCity: true } },
} as const satisfies Prisma.OfferInclude;
type FullOffer = Prisma.OfferGetPayload<{ include: typeof OFFER_INCLUDE }>;

function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

/** PENDING offers past their validity are shown and treated as EXPIRED. */
export function effectiveStatus(o: Pick<Offer, 'status' | 'validUntil'>, now = new Date()): OfferStatus {
  return o.status === 'PENDING' && o.validUntil <= now ? 'EXPIRED' : o.status;
}

const city = (c: City | null) => (c ? { id: c.id, slug: c.slug, nameAr: c.nameAr, nameFr: c.nameFr } : null);

@Injectable()
export class OffersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly parties: PartiesService,
    private readonly state: RequestStateService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------------------

  private carrierName(o: FullOffer) {
    if (o.company) return { kind: 'company' as const, name: o.company.tradeName ?? o.company.legalName, verified: o.company.status === 'VERIFIED' };
    return {
      kind: 'carrier' as const,
      name: o.carrier?.carrierProfile?.displayName ?? o.carrier?.fullName ?? '—',
      verified: o.carrier?.carrierProfile?.status === 'VERIFIED',
    };
  }

  private events(o: FullOffer, customerId: string) {
    return o.events.map((e: OfferEvent) => ({
      type: e.type,
      by: e.actorId === customerId ? ('customer' as const) : ('carrier' as const),
      priceCentimes: e.priceCentimes,
      message: e.message,
      createdAt: e.createdAt,
    }));
  }

  /** What the customer sees: the carrier's public name and badge, the vehicle class, never a phone or plate before booking. */
  private customerView(o: FullOffer) {
    return {
      id: o.id,
      status: effectiveStatus(o),
      priceCentimes: o.priceCentimes,
      currency: o.currency,
      includesLoading: o.includesLoading,
      includesUnloading: o.includesUnloading,
      includesTolls: o.includesTolls,
      extraServices: o.extraServices,
      notes: o.notes,
      validUntil: o.validUntil,
      counterPriceCentimes: o.counterPriceCentimes,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      carrier: this.carrierName(o),
      vehicle: { category: o.vehicle.category, maxWeightKg: o.vehicle.maxWeightKg, refrigerated: o.vehicle.refrigerated },
      trip: o.trip ? { isReturn: o.trip.isReturn, departureDate: isoDate(o.trip.departureDate) } : null,
      /** Offered from a vehicle announced as free, not from a planned trip. */
      availableNow: o.availabilityId !== null,
      events: this.events(o, o.request.customerId),
    };
  }

  /** What the carrier sees of its own offer. */
  private carrierView(o: FullOffer) {
    return {
      ...this.customerView(o),
      vehicle: { id: o.vehicle.id, category: o.vehicle.category, plateNumber: o.vehicle.plateNumber, maxWeightKg: o.vehicle.maxWeightKg, refrigerated: o.vehicle.refrigerated },
      trip: o.trip
        ? { id: o.trip.id, isReturn: o.trip.isReturn, departureDate: isoDate(o.trip.departureDate), origin: city(o.trip.origin), destination: city(o.trip.destination) }
        : null,
      availabilityId: o.availabilityId,
      request: {
        id: o.request.id,
        status: o.request.status,
        pickupCity: city(o.request.pickupCity),
        dropoffCity: city(o.request.dropoffCity),
        pickupDate: o.request.pickupDate ? isoDate(o.request.pickupDate) : null,
        totalWeightKg: o.request.totalWeightKg,
      },
    };
  }

  private load(db: Tx | PrismaService, id: string): Promise<FullOffer | null> {
    return db.offer.findUnique({ where: { id }, include: OFFER_INCLUDE });
  }

  // ---------------------------------------------------------------------------
  // Locks: always request row first, then offer rows, in every write path (no deadlocks with accept).
  // ---------------------------------------------------------------------------

  private async lockRequest(tx: Tx, requestId: string): Promise<RequestWithItems> {
    await tx.$queryRaw`SELECT id FROM transport_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
    const r = await tx.transportRequest.findUnique({ where: { id: requestId }, include: { items: true, moving: true } });
    if (!r) throw new NotFoundException('request_not_found');
    return r;
  }

  private async lockOffer(tx: Tx, offerId: string): Promise<{ offer: Offer; request: RequestWithItems }> {
    const head = await tx.offer.findUnique({ where: { id: offerId }, select: { requestId: true } });
    if (!head) throw new NotFoundException('offer_not_found');
    const request = await this.lockRequest(tx, head.requestId);
    await tx.$queryRaw`SELECT id FROM offers WHERE id = ${offerId}::uuid FOR UPDATE`;
    const offer = await tx.offer.findUniqueOrThrow({ where: { id: offerId } });
    return { offer, request };
  }

  private assertOpenAndCurrent(r: TransportRequest): void {
    const lastDay = r.pickupDate ? isoDate(addDays(r.pickupDate, r.flexibleDays)) : null;
    if (!OPEN.includes(r.status) || !lastDay || lastDay < moroccoToday()) throw new ConflictException('request_not_open');
  }

  private assertFits(vehicle: Vehicle, r: RequestWithItems, tolerated: readonly FitProblem[] = []): void {
    const fit = cargoFit(vehicle, { preferredVehicleCategory: r.preferredVehicleCategory, items: r.items, moving: r.moving });
    const problems = fit.problems.filter((p) => !tolerated.includes(p));
    if (problems.length) throw new UnprocessableEntityException({ message: 'vehicle_not_compatible', problems });
  }

  private async assertTrip(tx: Tx, user: AuthUser, tripId: string, vehicle: Vehicle, r: RequestWithItems): Promise<void> {
    const trip = await tx.trip.findFirst({ where: { id: tripId, ...(await this.parties.scope(user)) }, include: { origin: true } });
    if (!trip) throw new NotFoundException('trip_not_found');
    if (trip.vehicleId !== vehicle.id) throw new UnprocessableEntityException('trip_vehicle_mismatch');
    if (trip.status === 'DEPARTED' || (trip.status === 'OPEN' && isExpired(trip))) throw new ConflictException('trip_departed');
    // Only what is on board on the load's own stretch of road counts.
    const { onBoardKg } = await roomOnTrip(tx, tripId, { pickupCityId: r.pickupCityId!, dropoffCityId: r.dropoffCityId! });
    const pickup = await tx.city.findUniqueOrThrow({ where: { id: r.pickupCityId! } });
    const problems = tripProblems({ ...trip, reservedKg: onBoardKg, departureDate: isoDate(trip.departureDate) }, { ...this.loadOf(r), kmFromOrigin: geoKm(trip.origin, pickup) });
    if (problems.length) throw new UnprocessableEntityException({ message: 'trip_not_compatible', problems });
  }

  private async assertAvailability(tx: Tx, user: AuthUser, id: string, vehicle: Vehicle, r: RequestWithItems): Promise<void> {
    const a = await tx.vehicleAvailability.findFirst({ where: { id, ...(await this.parties.scope(user)) } });
    if (!a) throw new NotFoundException('availability_not_found');
    if (a.vehicleId !== vehicle.id) throw new UnprocessableEntityException('availability_vehicle_mismatch');
    const problems = availabilityProblems(a, this.loadOf(r));
    if (problems.length) throw new UnprocessableEntityException({ message: 'availability_not_compatible', problems });
  }

  private loadOf(r: RequestWithItems) {
    return { pickupDate: isoDate(r.pickupDate!), flexibleDays: r.flexibleDays, pickupTimeFrom: r.pickupTimeFrom, pickupTimeTo: r.pickupTimeTo, totalWeightKg: r.totalWeightKg, categories: r.items.map((i) => i.category) };
  }

  // ---------------------------------------------------------------------------
  // Carrier actions
  // ---------------------------------------------------------------------------

  async create(user: AuthUser, ip: string | null, requestId: string, d: CreateOffer) {
    const vehicle = await this.parties.eligibleVehicle(user, d.vehicleId);
    const party = partyOf(vehicle);
    const id = await this.prisma.$transaction(async (tx) => {
      const r = await this.lockRequest(tx, requestId);
      if (r.customerId === user.id) throw new NotFoundException('request_not_found');
      this.assertOpenAndCurrent(r);
      this.assertFits(vehicle, r);
      if (d.tripId) await this.assertTrip(tx, user, d.tripId, vehicle, r);
      if (d.availabilityId) await this.assertAvailability(tx, user, d.availabilityId, vehicle, r);

      // One live offer per carrier party and request: revise it instead of stacking offers.
      const existing = await tx.offer.findFirst({
        where: { requestId, status: 'PENDING', validUntil: { gt: new Date() }, ...(party.companyId ? { companyId: party.companyId } : { carrierUserId: party.carrierUserId }) },
      });
      if (existing) throw new ConflictException('offer_exists');

      const offer = await tx.offer.create({
        data: {
          requestId,
          ...party,
          vehicleId: vehicle.id,
          tripId: d.tripId ?? null,
          availabilityId: d.availabilityId ?? null,
          createdById: user.id,
          priceCentimes: d.priceCentimes,
          includesLoading: d.includesLoading,
          includesUnloading: d.includesUnloading,
          includesTolls: d.includesTolls,
          extraServices: clean(d.extraServices),
          notes: clean(d.notes),
          validUntil: new Date(Date.now() + d.validHours * HOUR),
        },
      });
      await tx.offerEvent.create({ data: { offerId: offer.id, type: 'CREATED', actorId: user.id, priceCentimes: offer.priceCentimes, message: offer.notes } });
      if (r.status === 'PUBLISHED') {
        await this.state.transition(tx, { requestId, from: 'PUBLISHED', to: 'OFFERS_RECEIVED', actor: 'system', actorId: user.id });
      }
      await this.audit.log(
        { action: 'offer.created', actorId: user.id, entityType: 'offer', entityId: offer.id, metadata: { requestId, priceCentimes: offer.priceCentimes }, ip },
        tx,
      );
      await this.notifications.notify(tx, [r.customerId], 'offer.received', { requestId, offerId: offer.id, priceCentimes: offer.priceCentimes }, user.id);
      return offer.id;
    });
    return this.carrierView((await this.load(this.prisma, id))!);
  }

  private async requireParty(user: AuthUser, offer: Offer): Promise<void> {
    if (!(await this.parties.actsFor(user, offer))) throw new NotFoundException('offer_not_found');
  }

  async revise(user: AuthUser, ip: string | null, offerId: string, d: ReviseOffer) {
    await this.prisma.$transaction(async (tx) => {
      const { offer, request } = await this.lockOffer(tx, offerId);
      await this.requireParty(user, offer);
      if (offer.status !== 'PENDING') throw new ConflictException('offer_not_pending');
      this.assertOpenAndCurrent(request);
      const expired = offer.validUntil <= new Date();
      const validUntil = d.validHours !== undefined ? new Date(Date.now() + d.validHours * HOUR) : expired ? new Date(Date.now() + 48 * HOUR) : undefined;
      const { message, validHours: _v, ...fields } = d;
      const changed = Object.keys(fields).filter((k) => (fields as Record<string, unknown>)[k] !== undefined);
      await tx.offer.update({
        where: { id: offerId },
        data: {
          ...(d.priceCentimes !== undefined ? { priceCentimes: d.priceCentimes } : {}),
          ...(d.includesLoading !== undefined ? { includesLoading: d.includesLoading } : {}),
          ...(d.includesUnloading !== undefined ? { includesUnloading: d.includesUnloading } : {}),
          ...(d.includesTolls !== undefined ? { includesTolls: d.includesTolls } : {}),
          ...(d.extraServices !== undefined ? { extraServices: clean(d.extraServices) } : {}),
          ...(d.notes !== undefined ? { notes: clean(d.notes) } : {}),
          ...(validUntil ? { validUntil } : {}),
        },
      });
      await tx.offerEvent.create({
        data: {
          offerId,
          type: 'REVISED',
          actorId: user.id,
          priceCentimes: d.priceCentimes ?? offer.priceCentimes,
          message: clean(message),
          data: { fields: changed, previousPriceCentimes: offer.priceCentimes },
        },
      });
      await this.audit.log({ action: 'offer.revised', actorId: user.id, entityType: 'offer', entityId: offerId, metadata: { fields: changed }, ip }, tx);
      await this.notifications.notify(tx, [request.customerId], 'offer.revised', { requestId: request.id, offerId }, user.id);
    });
    return this.carrierView((await this.load(this.prisma, offerId))!);
  }

  async withdraw(user: AuthUser, ip: string | null, offerId: string) {
    await this.prisma.$transaction(async (tx) => {
      const { offer, request } = await this.lockOffer(tx, offerId);
      await this.requireParty(user, offer);
      if (offer.status !== 'PENDING') throw new ConflictException('offer_not_pending');
      await tx.offer.update({ where: { id: offerId }, data: { status: 'WITHDRAWN' } });
      await this.notifications.notify(tx, [request.customerId], 'offer.withdrawn', { requestId: request.id, offerId }, user.id);
      await tx.offerEvent.create({ data: { offerId, type: 'WITHDRAWN', actorId: user.id, priceCentimes: offer.priceCentimes } });
      await this.audit.log({ action: 'offer.withdrawn', actorId: user.id, entityType: 'offer', entityId: offerId, ip }, tx);
    });
    return this.carrierView((await this.load(this.prisma, offerId))!);
  }

  // ---------------------------------------------------------------------------
  // Customer actions
  // ---------------------------------------------------------------------------

  private requireCustomer(user: AuthUser, request: TransportRequest): void {
    if (request.customerId !== user.id) throw new NotFoundException('offer_not_found');
  }

  async reject(user: AuthUser, ip: string | null, offerId: string, reason: string | null | undefined) {
    await this.prisma.$transaction(async (tx) => {
      const { offer, request } = await this.lockOffer(tx, offerId);
      this.requireCustomer(user, request);
      if (offer.status !== 'PENDING') throw new ConflictException('offer_not_pending');
      await tx.offer.update({ where: { id: offerId }, data: { status: 'REJECTED' } });
      await tx.offerEvent.create({ data: { offerId, type: 'REJECTED', actorId: user.id, priceCentimes: offer.priceCentimes, message: clean(reason) } });
      await this.audit.log({ action: 'offer.rejected', actorId: user.id, entityType: 'offer', entityId: offerId, ip }, tx);
      await this.notifications.notify(tx, await this.notifications.partyUsers(tx, offer), 'offer.rejected', { requestId: request.id, offerId }, user.id);
    });
    return this.customerView((await this.load(this.prisma, offerId))!);
  }

  async counter(user: AuthUser, ip: string | null, offerId: string, d: CounterOffer) {
    await this.prisma.$transaction(async (tx) => {
      const { offer, request } = await this.lockOffer(tx, offerId);
      this.requireCustomer(user, request);
      if (offer.status !== 'PENDING') throw new ConflictException('offer_not_pending');
      if (offer.validUntil <= new Date()) throw new ConflictException('offer_expired');
      this.assertOpenAndCurrent(request);
      await tx.offer.update({ where: { id: offerId }, data: { counterPriceCentimes: d.priceCentimes } });
      await tx.offerEvent.create({ data: { offerId, type: 'COUNTERED', actorId: user.id, priceCentimes: d.priceCentimes, message: clean(d.message) } });
      if (request.status === 'OFFERS_RECEIVED') {
        await this.state.transition(tx, { requestId: request.id, from: 'OFFERS_RECEIVED', to: 'NEGOTIATING', actor: 'customer', actorId: user.id });
      }
      await this.audit.log({ action: 'offer.countered', actorId: user.id, entityType: 'offer', entityId: offerId, metadata: { priceCentimes: d.priceCentimes }, ip }, tx);
      await this.notifications.notify(tx, await this.notifications.partyUsers(tx, offer), 'offer.countered', { requestId: request.id, offerId, priceCentimes: d.priceCentimes }, user.id);
    });
    return this.customerView((await this.load(this.prisma, offerId))!);
  }

  /** The offer may be days old: the vehicle, and the carrier or company behind it, must still be verified and active. */
  private async assertCarrierStillEligible(tx: Tx, offer: Offer, vehicle: Vehicle): Promise<void> {
    const sameParty = offer.companyId ? vehicle.companyId === offer.companyId : !vehicle.companyId && vehicle.ownerUserId === offer.carrierUserId;
    let ok = vehicle.status === 'VERIFIED' && sameParty;
    if (ok && offer.companyId) {
      const company = await tx.company.findUnique({ where: { id: offer.companyId }, select: { status: true } });
      ok = company?.status === 'VERIFIED';
    } else if (ok) {
      const carrier = await tx.user.findUnique({ where: { id: offer.carrierUserId! }, select: { status: true, carrierProfile: { select: { status: true } } } });
      ok = carrier?.status === 'ACTIVE' && carrier.carrierProfile?.status === 'VERIFIED';
    }
    if (!ok) throw new ConflictException('carrier_not_eligible');
  }

  /**
   * Accepts exactly one offer for a request (spec §6.3). Under the request row lock it re-checks everything, reserves
   * trip capacity with a conditional update, closes the other offers, creates the booking (unique per request and per
   * offer) and moves the request to BOOKED. Concurrent accepts serialise on the lock; the loser gets 409.
   */
  async accept(user: AuthUser, ip: string | null, offerId: string, seenUpdatedAt: Date) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { offer, request } = await this.lockOffer(tx, offerId);
        this.requireCustomer(user, request);
        if (!OPEN.includes(request.status)) throw new ConflictException('request_already_booked');
        if (offer.status !== 'PENDING') throw new ConflictException('offer_not_pending');
        if (offer.validUntil <= new Date()) throw new ConflictException('offer_expired');
        // The carrier may have revised the price or terms while the customer had an older page open.
        if (offer.updatedAt.getTime() !== seenUpdatedAt.getTime()) throw new ConflictException('offer_changed');

        const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: offer.vehicleId } });
        await this.assertCarrierStillEligible(tx, offer, vehicle);
        // What the vehicle's page says may have changed or been incomplete: the carrier saw the load and committed to it.
        this.assertFits(vehicle, request, ['vehicle_dimensions_missing', 'moving_not_offered']);

        let reservedKg = 0;
        let segment: { routeFrom: number; routeTo: number } | null = null;
        if (offer.tripId) {
          segment = await reserveOnTrip(tx, offer.tripId, { pickupCityId: request.pickupCityId!, dropoffCityId: request.dropoffCityId!, kg: request.totalWeightKg });
          // The row is locked now: what it says about the departure cannot change under us.
          const trip = await tx.trip.findUniqueOrThrow({ where: { id: offer.tripId } });
          if (trip.status !== 'OPEN' || isExpired(trip)) throw new ConflictException('trip_departed');
          if (!segment) throw new ConflictException('trip_capacity_exceeded');
          reservedKg = request.totalWeightKg;
        }
        if (offer.availabilityId) {
          // The offer keeps its own validity even if the announcement ended meanwhile; ending it by hand closes its offers.
          const reserved = await tx.$executeRaw`
            UPDATE vehicle_availabilities SET reserved_kg = reserved_kg + ${request.totalWeightKg}, updated_at = now()
            WHERE id = ${offer.availabilityId}::uuid AND reserved_kg + ${request.totalWeightKg} <= capacity_kg`;
          if (reserved !== 1) throw new ConflictException('availability_capacity_exceeded');
          reservedKg = request.totalWeightKg;
        }

        const accepted = await tx.offer.updateMany({ where: { id: offerId, status: 'PENDING' }, data: { status: 'ACCEPTED' } });
        if (accepted.count !== 1) throw new ConflictException('offer_not_pending');
        await tx.offerEvent.create({ data: { offerId, type: 'ACCEPTED', actorId: user.id, priceCentimes: offer.priceCentimes } });

        const others = await tx.offer.findMany({ where: { requestId: request.id, status: 'PENDING', id: { not: offerId } }, select: { id: true, priceCentimes: true } });
        if (others.length) {
          await tx.offer.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { status: 'CLOSED' } });
          await tx.offerEvent.createMany({
            data: others.map((o) => ({ offerId: o.id, type: 'CLOSED' as const, actorId: user.id, priceCentimes: o.priceCentimes, data: { reason: 'other_offer_accepted' } })),
          });
        }

        const booking = await tx.booking.create({
          data: {
            requestId: request.id,
            offerId,
            customerId: request.customerId,
            carrierUserId: offer.carrierUserId,
            companyId: offer.companyId,
            vehicleId: offer.vehicleId,
            tripId: offer.tripId,
            availabilityId: offer.availabilityId,
            ...segment,
            agreedPriceCentimes: offer.priceCentimes,
            currency: offer.currency,
            reservedKg,
          },
        });
        await this.state.transition(tx, { requestId: request.id, from: OPEN, to: 'BOOKED', actor: 'customer', actorId: user.id });
        await this.audit.log(
          {
            action: 'offer.accepted',
            actorId: user.id,
            entityType: 'booking',
            entityId: booking.id,
            metadata: { offerId, requestId: request.id, priceCentimes: offer.priceCentimes, closedOffers: others.length },
            ip,
          },
          tx,
        );
        await this.notifications.notify(tx, await this.notifications.partyUsers(tx, offer, offer.vehicleId), 'offer.accepted', { requestId: request.id, offerId, bookingId: booking.id }, user.id);
        return { bookingId: booking.id, requestId: request.id, offerId };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('request_already_booked');
      throw e;
    }
  }

  // ---------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------

  /** The customer (and staff) see every offer on their request; a carrier sees only its own party's offers. */
  /** Average rating received by each offering party (carrier or company), from completed bookings. */
  private async ratings(rows: Pick<Offer, 'carrierUserId' | 'companyId'>[]): Promise<Map<string, { average: number | null; count: number }>> {
    const users = [...new Set(rows.filter((o) => !o.companyId && o.carrierUserId).map((o) => o.carrierUserId!))];
    const companies = [...new Set(rows.filter((o) => o.companyId).map((o) => o.companyId!))];
    const out = new Map<string, { average: number | null; count: number }>();
    const put = (id: string | null, avg: number | null, count: number) => id && out.set(id, { average: avg == null ? null : Math.round(avg * 10) / 10, count });
    if (users.length) {
      for (const g of await this.prisma.review.groupBy({ by: ['targetUserId'], where: { targetUserId: { in: users }, authorSide: 'CUSTOMER' }, _avg: { rating: true }, _count: { _all: true } })) {
        put(g.targetUserId, g._avg.rating, g._count._all);
      }
    }
    if (companies.length) {
      for (const g of await this.prisma.review.groupBy({ by: ['targetCompanyId'], where: { targetCompanyId: { in: companies } }, _avg: { rating: true }, _count: { _all: true } })) {
        put(g.targetCompanyId, g._avg.rating, g._count._all);
      }
    }
    return out;
  }

  async listForRequest(user: AuthUser, requestId: string) {
    const request = await this.prisma.transportRequest.findUnique({ where: { id: requestId }, select: { customerId: true } });
    if (!request) throw new NotFoundException('request_not_found');
    const staff = user.roles.includes('ADMIN') || user.roles.includes('SUPPORT');
    if (request.customerId === user.id || staff) {
      const rows = await this.prisma.offer.findMany({ where: { requestId }, include: OFFER_INCLUDE, orderBy: { createdAt: 'asc' } });
      const ratings = await this.ratings(rows);
      return {
        view: 'customer' as const,
        items: rows.map((o) => ({ ...this.customerView(o), rating: ratings.get(o.companyId ?? o.carrierUserId ?? '') ?? { average: null, count: 0 } })),
      };
    }
    const rows = await this.prisma.offer.findMany({ where: { requestId, ...(await this.parties.scope(user)) }, include: OFFER_INCLUDE, orderBy: { createdAt: 'asc' } });
    if (!rows.length) {
      // Do not reveal whether the request exists unless the caller is entitled to see it.
      throw new NotFoundException('request_not_found');
    }
    return { view: 'carrier' as const, items: rows.map((o) => this.carrierView(o)) };
  }

  async mine(user: AuthUser, q: Pagination & { status?: OfferStatus }) {
    if (!user.roles.includes('CARRIER') && !user.roles.includes('COMPANY')) throw new ForbiddenException('carrier_role_required');
    const where: Prisma.OfferWhereInput = { ...(await this.parties.scope(user)), ...(q.status ? { status: q.status } : {}) };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.offer.findMany({ where, include: OFFER_INCLUDE, orderBy: { updatedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.offer.count({ where }),
    ]);
    return { items: rows.map((o) => this.carrierView(o)), page: q.page, pageSize: q.pageSize, total };
  }
}
