import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import { ACTIVE_BOOKING_STATUSES, moroccoToday, redactContacts, routeOptions, tripExpired, type Pagination, type createTripSchema, type updateTripSchema } from '@alocamio/shared';
import type { City, Prisma, Trip, TripStatus, TripStop, Vehicle } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestsService } from '../requests/requests.service';
import { PartiesService, partyOf } from './parties.service';
import { closeLinkedOffers, lockLinkedOffers } from './capacity';

type CreateTrip = z.output<typeof createTripSchema>;
type UpdateTrip = z.output<typeof updateTripSchema>;
type FullTrip = Trip & { origin: City; destination: City; vehicle: Vehicle; stops: (TripStop & { city: City })[]; returnTrip: { id: string } | null };

export const TRIP_INCLUDE = { origin: true, destination: true, vehicle: true, stops: { include: { city: true }, orderBy: { position: 'asc' } }, returnTrip: { select: { id: true } } } as const satisfies Prisma.TripInclude;
const INCLUDE = TRIP_INCLUDE;
const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const cityView = (c: City) => ({ id: c.id, slug: c.slug, nameAr: c.nameAr, nameFr: c.nameFr });

const city = cityView;

export const isExpired = (t: Pick<Trip, 'departureDate' | 'flexibleDays' | 'departureTimeTo'>) => tripExpired({ ...t, departureDate: isoDate(t.departureDate) });

export function tripView(t: FullTrip) {
  return {
    id: t.id,
    status: t.status,
    /** Still open, but its departure has passed: no longer shown to customers. */
    expired: t.status === 'OPEN' && isExpired(t),
    origin: city(t.origin),
    destination: city(t.destination),
    via: t.stops.map((s) => city(s.city)),
    departureDate: isoDate(t.departureDate),
    flexibleDays: t.flexibleDays,
    departureTimeFrom: t.departureTimeFrom,
    departureTimeTo: t.departureTimeTo,
    capacityKg: t.capacityKg,
    reservedKg: t.reservedKg,
    availableKg: t.capacityKg - t.reservedKg,
    acceptedCategories: t.acceptedCategories,
    isReturn: t.isReturn,
    /** Null = the platform's default. */
    maxDetourKm: t.maxDetourKm,
    acceptsAlongRoute: t.acceptsAlongRoute,
    returnOfId: t.returnOfId,
    returnTripId: t.returnTrip?.id ?? null,
    notes: t.notes,
    cancelReason: t.cancelReason,
    companyId: t.companyId,
    vehicle: { id: t.vehicle.id, category: t.vehicle.category, plateNumber: t.vehicle.plateNumber, maxWeightKg: t.vehicle.maxWeightKg, refrigerated: t.vehicle.refrigerated },
    createdAt: t.createdAt,
  };
}

@Injectable()
export class TripsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly parties: PartiesService,
    private readonly requests: RequestsService,
  ) {}

  /** The trip's cities in order. Without an explicit list, the usual road between the two cities is used when known. */
  async route(originId: number, destinationId: number, via: number[] | undefined): Promise<number[]> {
    const cities = await this.requests.cities();
    const byId = new Map(cities.map((c) => [c.id, c]));
    const ids = [originId, ...(via ?? []), destinationId];
    if (ids.some((id) => !byId.has(id))) throw new BadRequestException('unknown_city');
    if (via) return via;
    const usual = routeOptions(byId.get(originId)!, byId.get(destinationId)!)[0];
    return usual ? usual.via.flatMap((slug) => cities.find((c) => c.slug === slug)?.id ?? []) : [];
  }

  /** `within` runs in the same transaction (e.g. to mark the voice note it came from as confirmed). */
  async create(user: AuthUser, ip: string | null, d: CreateTrip, within?: (tx: Prisma.TransactionClient, tripId: string) => Promise<void>) {
    const vehicle = await this.parties.eligibleVehicle(user, d.vehicleId);
    if (d.capacityKg > vehicle.maxWeightKg) throw new BadRequestException('capacity_exceeds_vehicle');
    if (d.departureDate < moroccoToday()) throw new BadRequestException('departure_in_past');
    const via = await this.route(d.originCityId, d.destinationCityId, d.viaCityIds);
    const trip = await this.prisma.$transaction(async (tx) => {
      const common = {
        ...partyOf(vehicle),
        vehicleId: vehicle.id,
        createdById: user.id,
        flexibleDays: d.flexibleDays,
        capacityKg: d.capacityKg,
        acceptedCategories: [...new Set(d.acceptedCategories)],
        maxDetourKm: d.maxDetourKm ?? null,
        acceptsAlongRoute: d.acceptsAlongRoute,
      };
      const t = await tx.trip.create({
        data: {
          ...common,
          originCityId: d.originCityId,
          destinationCityId: d.destinationCityId,
          stops: { createMany: { data: via.map((cityId, position) => ({ cityId, position })) } },
          departureDate: toDate(d.departureDate),
          departureTimeFrom: d.departureTimeFrom ?? null,
          departureTimeTo: d.departureTimeTo ?? null,
          isReturn: d.isReturn,
          notes: d.notes ? redactContacts(d.notes) : null,
        },
        include: INCLUDE,
      });
      if (d.returnDate) {
        t.returnTrip = await tx.trip.create({
          data: {
            ...common,
            originCityId: d.destinationCityId,
            destinationCityId: d.originCityId,
            stops: { createMany: { data: [...via].reverse().map((cityId, position) => ({ cityId, position })) } },
            departureDate: toDate(d.returnDate),
            isReturn: true,
            returnOfId: t.id,
          },
          select: { id: true },
        });
        await this.audit.log({ action: 'trip.created', actorId: user.id, entityType: 'trip', entityId: t.returnTrip.id, metadata: { isReturn: true, returnOfId: t.id }, ip }, tx);
      }
      await this.audit.log({ action: 'trip.created', actorId: user.id, entityType: 'trip', entityId: t.id, metadata: { isReturn: t.isReturn }, ip }, tx);
      if (within) await within(tx, t.id);
      return t;
    });
    return tripView(trip);
  }

  async mine(user: AuthUser, q: Pagination & { status?: TripStatus }) {
    const where: Prisma.TripWhereInput = { ...(await this.parties.scope(user)), ...(q.status ? { status: q.status } : {}) };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.trip.findMany({ where, include: INCLUDE, orderBy: [{ departureDate: 'asc' }, { createdAt: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.trip.count({ where }),
    ]);
    return { items: rows.map(tripView), page: q.page, pageSize: q.pageSize, total };
  }

  /**
   * After an intercity booking: the way back, ready to announce. Only a suggestion; the carrier picks the date and confirms.
   * Null when it does not apply or when the vehicle already has an open trip covering it.
   */
  async returnSuggestion(user: AuthUser, bookingId: string) {
    const b = await this.prisma.booking.findFirst({
      where: { id: bookingId, ...(await this.parties.scope(user)) },
      include: { vehicle: true, request: { include: { pickupCity: true, dropoffCity: true } } },
    });
    if (!b) throw new NotFoundException('booking_not_found');
    const { request: r, vehicle } = b;
    const { pickupCity, dropoffCity } = r;
    const applies = ['BOOKED', 'PICKUP_PENDING', 'IN_TRANSIT', 'DELIVERED_PENDING_CONFIRMATION', 'COMPLETED'].includes(r.status);
    if (!applies || r.serviceType !== 'INTERCITY' || !pickupCity || !dropoffCity || !r.pickupDate || vehicle.status !== 'VERIFIED') return { suggestion: null };
    const today = moroccoToday();
    const pickupDate = isoDate(r.pickupDate);
    // An old booking says nothing about where the truck is now.
    if (pickupDate < isoDate(new Date(toDate(today).getTime() - 7 * 86_400_000))) return { suggestion: null };
    const announced = await this.prisma.trip.findFirst({
      where: { vehicleId: vehicle.id, status: 'OPEN', departureDate: { gte: r.pickupDate }, origin: { zone: dropoffCity.zone }, destination: { zone: pickupCity.zone } },
      select: { id: true },
    });
    if (announced) return { suggestion: null };
    const nextDay = isoDate(new Date(r.pickupDate.getTime() + 86_400_000));
    return {
      suggestion: {
        vehicleId: vehicle.id,
        origin: city(dropoffCity),
        destination: city(pickupCity),
        earliestDate: pickupDate > today ? pickupDate : today,
        departureDate: nextDay > today ? nextDay : today,
        capacityKg: vehicle.maxWeightKg,
      },
    };
  }

  private async own(user: AuthUser, id: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<FullTrip> {
    const t = await db.trip.findFirst({ where: { id, ...(await this.parties.scope(user)) }, include: INCLUDE });
    if (!t) throw new NotFoundException('trip_not_found');
    return t;
  }

  async get(user: AuthUser, id: string) {
    return tripView(await this.own(user, id));
  }

  async update(user: AuthUser, ip: string | null, id: string, d: UpdateTrip) {
    const scope = await this.parties.scope(user);
    const trip = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM trips WHERE id = ${id}::uuid FOR UPDATE`;
      const cur = await tx.trip.findFirst({ where: { id, ...scope }, include: INCLUDE });
      if (!cur) throw new NotFoundException('trip_not_found');
      if (cur.status !== 'OPEN') throw new ConflictException('trip_not_open');
      if (d.capacityKg !== undefined) {
        if (d.capacityKg > cur.vehicle.maxWeightKg) throw new BadRequestException('capacity_exceeds_vehicle');
        if (d.capacityKg < cur.reservedKg) throw new ConflictException('capacity_below_reserved');
      }
      if (d.departureDate && d.departureDate < moroccoToday()) throw new BadRequestException('departure_in_past');
      const from = d.departureTimeFrom !== undefined ? d.departureTimeFrom : cur.departureTimeFrom;
      const to = d.departureTimeTo !== undefined ? d.departureTimeTo : cur.departureTimeTo;
      if (from && to && from > to) throw new BadRequestException('time_range_invalid');
      if (d.viaCityIds) {
        // Accepted loads hold their stretch of the current road.
        if (cur.reservedKg > 0) throw new ConflictException('trip_has_bookings');
        const all = [cur.originCityId, ...d.viaCityIds, cur.destinationCityId];
        if (new Set(all).size !== all.length) throw new BadRequestException('route_city_repeated');
        await this.route(cur.originCityId, cur.destinationCityId, d.viaCityIds);
        await tx.tripStop.deleteMany({ where: { tripId: id } });
      }
      const t = await tx.trip.update({
        where: { id },
        data: {
          ...(d.viaCityIds ? { stops: { createMany: { data: d.viaCityIds.map((cityId, position) => ({ cityId, position })) } } } : {}),
          ...(d.departureDate ? { departureDate: toDate(d.departureDate) } : {}),
          ...(d.flexibleDays !== undefined ? { flexibleDays: d.flexibleDays } : {}),
          ...(d.departureTimeFrom !== undefined ? { departureTimeFrom: d.departureTimeFrom } : {}),
          ...(d.departureTimeTo !== undefined ? { departureTimeTo: d.departureTimeTo } : {}),
          ...(d.maxDetourKm !== undefined ? { maxDetourKm: d.maxDetourKm } : {}),
          ...(d.acceptsAlongRoute !== undefined ? { acceptsAlongRoute: d.acceptsAlongRoute } : {}),
          ...(d.capacityKg !== undefined ? { capacityKg: d.capacityKg } : {}),
          ...(d.acceptedCategories ? { acceptedCategories: [...new Set(d.acceptedCategories)] } : {}),
          ...(d.notes !== undefined ? { notes: d.notes ? redactContacts(d.notes) : null } : {}),
        },
        include: INCLUDE,
      });
      await this.audit.log({ action: 'trip.updated', actorId: user.id, entityType: 'trip', entityId: id, metadata: { fields: Object.keys(d) }, ip }, tx);
      return t;
    });
    return tripView(trip);
  }

  /** Locks the trip (after its offers) for the rest of the transaction; 404 if the user does not manage it. */
  private async lockOwn(tx: Prisma.TransactionClient, scope: Prisma.TripWhereInput, id: string): Promise<Trip> {
    await lockLinkedOffers(tx, { tripId: id });
    await tx.$queryRaw`SELECT id FROM trips WHERE id = ${id}::uuid FOR UPDATE`;
    const cur = await tx.trip.findFirst({ where: { id, ...scope } });
    if (!cur) throw new NotFoundException('trip_not_found');
    return cur;
  }

  /**
   * Cancelling closes the trip's pending offers. A trip with bookings cannot be cancelled here (booking rules: Phase 7).
   * The way back announced with it goes too, unless it already has a booking: without the way out there is no way back.
   */
  async cancel(user: AuthUser, ip: string | null, id: string, reason: string) {
    const scope = await this.parties.scope(user);
    const trip = await this.prisma.$transaction(async (tx) => {
      const cur = await this.lockOwn(tx, scope, id);
      if (cur.status !== 'OPEN') throw new ConflictException('trip_not_open');
      if (cur.reservedKg > 0) throw new ConflictException('trip_has_bookings');
      const linked = await tx.trip.findFirst({ where: { returnOfId: id, status: 'OPEN' }, select: { id: true } });
      const back = linked && (await this.lockOwn(tx, scope, linked.id));
      const ids = [id, ...(back?.status === 'OPEN' && back.reservedKg === 0 ? [back.id] : [])];
      for (const tripId of ids) {
        const closedOffers = await closeLinkedOffers(tx, { tripId }, user.id, 'trip_cancelled');
        await tx.trip.update({ where: { id: tripId }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason } });
        await this.audit.log({ action: 'trip.cancelled', actorId: user.id, entityType: 'trip', entityId: tripId, metadata: { closedOffers }, ip }, tx);
      }
      return this.own(user, id, tx);
    });
    return tripView(trip);
  }

  /** The carrier has left: customers no longer see the trip and its pending offers are closed. Bookings go on. */
  async depart(user: AuthUser, ip: string | null, id: string) {
    const scope = await this.parties.scope(user);
    const trip = await this.prisma.$transaction(async (tx) => {
      const cur = await this.lockOwn(tx, scope, id);
      if (cur.status !== 'OPEN') throw new ConflictException('trip_not_open');
      const closedOffers = await closeLinkedOffers(tx, { tripId: id }, user.id, 'trip_departed');
      await tx.trip.update({ where: { id }, data: { status: 'DEPARTED' } });
      await this.audit.log({ action: 'trip.departed', actorId: user.id, entityType: 'trip', entityId: id, metadata: { closedOffers }, ip }, tx);
      return this.own(user, id, tx);
    });
    return tripView(trip);
  }

  /** The trip is over. Refused while one of its bookings is still under way. */
  async complete(user: AuthUser, ip: string | null, id: string) {
    const scope = await this.parties.scope(user);
    const trip = await this.prisma.$transaction(async (tx) => {
      const cur = await this.lockOwn(tx, scope, id);
      if (cur.status !== 'OPEN' && cur.status !== 'DEPARTED') throw new ConflictException('trip_not_open');
      const active = await tx.booking.count({ where: { tripId: id, cancelledAt: null, request: { status: { in: [...ACTIVE_BOOKING_STATUSES, 'DISPUTED'] } } } });
      if (active > 0) throw new ConflictException('trip_has_active_bookings');
      const closedOffers = await closeLinkedOffers(tx, { tripId: id }, user.id, 'trip_completed');
      await tx.trip.update({ where: { id }, data: { status: 'COMPLETED' } });
      await this.audit.log({ action: 'trip.completed', actorId: user.id, entityType: 'trip', entityId: id, metadata: { closedOffers }, ip }, tx);
      return this.own(user, id, tx);
    });
    return tripView(trip);
  }
}
