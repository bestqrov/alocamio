import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { availabilityProblems, cargoFit, geoKm, moroccoToday, peakLoad, tripProblems, type FitNote } from '@alocamio/shared';
import { Prisma, type City, type Trip, type Vehicle, type VehicleAvailability } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { ENV, Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { FULL_INCLUDE, RequestsService, type FullRequest } from '../requests/requests.service';
import { PartiesService, type Party } from '../offers/parties.service';
import { LIVE_LOADS, TRIP_LINE, cityPoint, routeLoads } from '../offers/capacity';
import { AVAILABILITY_INCLUDE, AvailabilitiesService } from '../offers/availabilities.service';
import { TRIP_INCLUDE, cityView, isExpired, isoDate, tripView } from '../offers/trips.service';

/** Where a load can go: on a planned trip, or on a vehicle that is free now. */
export type MatchKind = 'trip' | 'availability';

interface PairRow {
  source_id: string;
  request_id: string;
  pickup_off_m: number;
  /** Null for a free vehicle without a destination: it goes anywhere. */
  dropoff_off_m: number | null;
  /** The stretch of the trip's road between the two cities. */
  seg_from: number | null;
  seg_to: number | null;
}

export type MatchReason =
  | { code: 'on_route'; pickupOffKm: number; dropoffOffKm: number }
  | { code: 'near_pickup'; pickupOffKm: number }
  | { code: 'dates_compatible' }
  | { code: 'capacity_available'; availableKg: number; loadKg: number }
  | { code: 'vehicle_fits'; notes: FitNote[] }
  | { code: 'category_accepted' }
  | { code: 'return_trip' };

/** Distances are rounded to 5 km so they never pinpoint a customer's address or a parked vehicle. */
const roundKm = (m: number) => Math.max(0, Math.round(m / 5000) * 5);
const OPEN_STATUSES = Prisma.sql`('PUBLISHED','OFFERS_RECEIVED','NEGOTIATING')`;
const geo = (x: string) => Prisma.raw(`${x}::gis.geography`);

/** Requests with their two points: exact pins when given, otherwise city centres. */
const REQUEST_POINTS = Prisma.sql`
  SELECT q.id,
         gis.ST_SetSRID(gis.ST_MakePoint(COALESCE(q.pickup_lng, pc.lng), COALESCE(q.pickup_lat, pc.lat)), 4326) AS p,
         gis.ST_SetSRID(gis.ST_MakePoint(COALESCE(q.dropoff_lng, dc.lng), COALESCE(q.dropoff_lat, dc.lat)), 4326) AS d,
         ${cityPoint('pc')} AS pcity, ${cityPoint('dc')} AS dcity
  FROM transport_requests q JOIN cities pc ON pc.id = q.pickup_city_id JOIN cities dc ON dc.id = q.dropoff_city_id
  WHERE q.status IN ${OPEN_STATUSES}`;

/** Who offers the transport, with what is needed to know if they may still work. */
const PARTY_INCLUDE = {
  carrier: { select: { fullName: true, status: true, carrierProfile: { select: { displayName: true, status: true } } } },
  company: { select: { legalName: true, tradeName: true, status: true } },
} as const;

type TripRow = Prisma.TripGetPayload<{ include: typeof TRIP_INCLUDE & typeof PARTY_INCLUDE & { bookings: typeof LIVE_LOADS } }>;
type AvailabilityRow = Prisma.VehicleAvailabilityGetPayload<{ include: typeof AVAILABILITY_INCLUDE & typeof PARTY_INCLUDE }>;
type Candidate = { reasons: MatchReason[] } & ({ kind: 'trip'; source: TripRow } | { kind: 'availability'; source: AvailabilityRow });

/**
 * Deterministic matching (spec §8), against planned trips and against vehicles free now.
 * A request matches a trip when its pickup and drop-off both lie within the accepted detour around the trip's route, in
 * the travel direction. The route joins the trip's cities in order (origin, cities passed through, destination); without
 * any in between it is a straight line. A free vehicle with a destination works the same way from where it is; without
 * one, only the pickup has to be near it. Also, dates and loading hours are compatible, and the room left, the accepted
 * cargo and the vehicle (weight, size, body, cold) all fit. Every match carries its reasons. A match is not a promise.
 */
@Injectable()
export class MatchingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: RequestsService,
    private readonly parties: PartiesService,
    private readonly availabilities: AvailabilitiesService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** PostGIS pre-filter. `filter` narrows it to one trip (t.id) or one request (r.id). */
  private tripPairs(filter: Prisma.Sql): Promise<PairRow[]> {
    return this.prisma.$queryRaw<PairRow[]>`
      WITH t AS (
        SELECT tr.id, tr.accepts_along_route AS along, COALESCE(tr.max_detour_km, ${this.env.MATCH_CORRIDOR_KM}::int) * 1000.0 AS margin,
               ${cityPoint('oc')} AS o, ${cityPoint('ec')} AS e, ${TRIP_LINE} AS line
        FROM trips tr JOIN cities oc ON oc.id = tr.origin_city_id JOIN cities ec ON ec.id = tr.destination_city_id
        WHERE tr.status = 'OPEN' AND tr.departure_date + tr.flexible_days >= ${moroccoToday()}::date
      ), r AS (${REQUEST_POINTS})
      SELECT * FROM (
        SELECT t.id AS source_id, r.id AS request_id,
               gis.ST_Distance(${geo('r.p')}, ${geo('t.line')}) AS pickup_off_m,
               gis.ST_Distance(${geo('r.d')}, ${geo('t.line')}) AS dropoff_off_m,
               gis.ST_LineLocatePoint(t.line, r.pcity) AS seg_from, gis.ST_LineLocatePoint(t.line, r.dcity) AS seg_to
        FROM t CROSS JOIN r
        WHERE ${filter}
          AND gis.ST_DWithin(${geo('r.p')}, ${geo('t.line')}, t.margin)
          AND gis.ST_DWithin(${geo('r.d')}, ${geo('t.line')}, t.margin)
          AND gis.ST_LineLocatePoint(t.line, r.p) < gis.ST_LineLocatePoint(t.line, r.d)
          AND (t.along OR (gis.ST_DWithin(${geo('r.p')}, ${geo('t.o')}, t.margin) AND gis.ST_DWithin(${geo('r.d')}, ${geo('t.e')}, t.margin)))
      ) m
      ORDER BY m.pickup_off_m + m.dropoff_off_m
      LIMIT 200`;
  }

  private availabilityPairs(filter: Prisma.Sql): Promise<PairRow[]> {
    return this.prisma.$queryRaw<PairRow[]>`
      WITH t0 AS (
        SELECT va.id, va.via_city_ids, va.destination_city_id, va.max_detour_km * 1000.0 AS margin,
               gis.ST_SetSRID(gis.ST_MakePoint(COALESCE(va.lng, hc.lng), COALESCE(va.lat, hc.lat)), 4326) AS here
        FROM vehicle_availabilities va JOIN cities hc ON hc.id = va.city_id
        WHERE va.status = 'ACTIVE' AND va.available_until > now()
      ), t AS (
        SELECT t0.id, t0.margin, t0.here,
               CASE WHEN t0.destination_city_id IS NOT NULL THEN
                 (SELECT gis.ST_MakeLine(s.pt ORDER BY s.pos)
                  FROM (
                    SELECT 0::bigint AS pos, t0.here AS pt
                    UNION ALL SELECT v.ord, ${cityPoint('c')} FROM unnest(t0.via_city_ids) WITH ORDINALITY AS v(id, ord) JOIN cities c ON c.id = v.id
                    UNION ALL SELECT 32767, ${cityPoint('c')} FROM cities c WHERE c.id = t0.destination_city_id
                  ) s)
               END AS line
        FROM t0
      ), r AS (${REQUEST_POINTS})
      SELECT * FROM (
        SELECT t.id AS source_id, r.id AS request_id,
               gis.ST_Distance(${geo('r.p')}, COALESCE(t.line, t.here)::gis.geography) AS pickup_off_m,
               gis.ST_Distance(${geo('r.d')}, ${geo('t.line')}) AS dropoff_off_m,
               NULL::float8 AS seg_from, NULL::float8 AS seg_to
        FROM t CROSS JOIN r
        WHERE ${filter}
          AND gis.ST_DWithin(${geo('r.p')}, COALESCE(t.line, t.here)::gis.geography, t.margin)
          AND (t.line IS NULL OR (
            gis.ST_DWithin(${geo('r.d')}, ${geo('t.line')}, t.margin)
            AND gis.ST_LineLocatePoint(t.line, r.p) < gis.ST_LineLocatePoint(t.line, r.d)))
      ) m
      ORDER BY m.pickup_off_m + COALESCE(m.dropoff_off_m, 0)
      LIMIT 200`;
  }

  private loadOf(r: FullRequest) {
    return { pickupDate: isoDate(r.pickupDate!), flexibleDays: r.flexibleDays, pickupTimeFrom: r.pickupTimeFrom, pickupTimeTo: r.pickupTimeTo, totalWeightKg: r.totalWeightKg, categories: r.items.map((i) => i.category) };
  }

  private reasons(source: { vehicle: Vehicle; acceptedCategories: string[]; isReturn?: boolean }, availableKg: number, r: FullRequest, pair: PairRow): MatchReason[] | null {
    const fit = cargoFit(source.vehicle, { preferredVehicleCategory: r.preferredVehicleCategory, items: r.items, moving: r.moving });
    if (!fit.fits) return null;
    const reasons: MatchReason[] = [
      pair.dropoff_off_m === null
        ? { code: 'near_pickup', pickupOffKm: roundKm(pair.pickup_off_m) }
        : { code: 'on_route', pickupOffKm: roundKm(pair.pickup_off_m), dropoffOffKm: roundKm(pair.dropoff_off_m) },
      { code: 'dates_compatible' },
      { code: 'capacity_available', availableKg, loadKg: r.totalWeightKg },
      { code: 'vehicle_fits', notes: fit.notes },
    ];
    if (source.acceptedCategories.length) reasons.push({ code: 'category_accepted' });
    if (source.isReturn) reasons.push({ code: 'return_trip' });
    return reasons;
  }

  private evaluateTrip(trip: Trip & { vehicle: Vehicle; origin: City; bookings: { reservedKg: number; routeFrom: number | null; routeTo: number | null }[] }, r: FullRequest, pair: PairRow): MatchReason[] | null {
    if (!r.pickupDate || isExpired(trip)) return null;
    const known = pair.seg_from !== null && pair.seg_to !== null && pair.seg_from < pair.seg_to;
    const reservedKg = known ? peakLoad(routeLoads(trip.bookings), pair.seg_from!, pair.seg_to!) : peakLoad(routeLoads(trip.bookings));
    const load = { ...this.loadOf(r), kmFromOrigin: r.pickupCity && geoKm(trip.origin, r.pickupCity) };
    if (tripProblems({ ...trip, reservedKg, departureDate: isoDate(trip.departureDate) }, load).length) return null;
    return this.reasons(trip, trip.capacityKg - reservedKg, r, pair);
  }

  private evaluateAvailability(a: VehicleAvailability & { vehicle: Vehicle }, r: FullRequest, pair: PairRow): MatchReason[] | null {
    if (!r.pickupDate || availabilityProblems(a, this.loadOf(r)).length) return null;
    return this.reasons(a, a.capacityKg - a.reservedKg, r, pair);
  }

  /** Open requests a carrier's trip or free vehicle could take, as the carrier may see them. */
  private async requestsFor(pairs: PairRow[], party: Party, evaluate: (r: FullRequest, pair: PairRow) => MatchReason[] | null) {
    const requests = await this.prisma.transportRequest.findMany({ where: { id: { in: pairs.map((p) => p.request_id) } }, include: FULL_INCLUDE });
    const byId = new Map(requests.map((r) => [r.id, r]));
    const today = moroccoToday();
    const excluded = new Set([party.carrierUserId, ...(party.companyId ? await this.companyUserIds(party.companyId) : [])]);
    return pairs.flatMap((pair) => {
      const r = byId.get(pair.request_id);
      if (!r || excluded.has(r.customerId) || !this.requests.isOpenAndCurrent(r, today)) return [];
      const reasons = evaluate(r, pair);
      if (!reasons) return [];
      const { media: _m, ...summary } = this.requests.carrierView(r);
      return [{ request: { ...summary, mediaCount: r.media.length }, reasons }];
    });
  }

  /** Carrier: open requests that fit one of its own trips (spec test 5). */
  async forTrip(user: AuthUser, tripId: string) {
    const trip = await this.prisma.trip.findFirst({ where: { id: tripId, ...(await this.parties.scope(user)) }, include: { ...TRIP_INCLUDE, bookings: LIVE_LOADS } });
    if (!trip) throw new NotFoundException('trip_not_found');
    if (trip.status !== 'OPEN') throw new ConflictException('trip_not_open');
    if (isExpired(trip)) throw new ConflictException('trip_departed');
    const items = await this.requestsFor(await this.tripPairs(Prisma.sql`t.id = ${tripId}::uuid`), trip, (r, pair) => this.evaluateTrip(trip, r, pair));
    return { trip: tripView(trip), items, corridorKm: trip.maxDetourKm ?? this.env.MATCH_CORRIDOR_KM };
  }

  /** Carrier: open requests for a vehicle it announced as free. */
  async forAvailability(user: AuthUser, id: string) {
    const a = await this.prisma.vehicleAvailability.findFirst({ where: { id, ...(await this.parties.scope(user)) }, include: AVAILABILITY_INCLUDE });
    if (!a) throw new NotFoundException('availability_not_found');
    if (a.status !== 'ACTIVE' || a.availableUntil <= new Date()) throw new ConflictException('availability_not_active');
    const items = await this.requestsFor(await this.availabilityPairs(Prisma.sql`t.id = ${id}::uuid`), a, (r, pair) => this.evaluateAvailability(a, r, pair));
    return { availability: await this.availabilities.view(a), items, corridorKm: a.maxDetourKm };
  }

  /** Every trip and free vehicle that could take this request, from carriers who may make an offer now. */
  private async candidates(r: FullRequest): Promise<Candidate[]> {
    if (!this.requests.isOpenAndCurrent(r, moroccoToday())) return [];
    const filter = Prisma.sql`r.id = ${r.id}::uuid`;
    const [tripPairs, freePairs] = await Promise.all([this.tripPairs(filter), this.availabilityPairs(filter)]);
    const ids = (pairs: PairRow[]) => ({ id: { in: pairs.map((p) => p.source_id) }, vehicle: { status: 'VERIFIED' as const } });
    const [trips, free] = await Promise.all([
      this.prisma.trip.findMany({ where: ids(tripPairs), include: { ...TRIP_INCLUDE, ...PARTY_INCLUDE, bookings: LIVE_LOADS } }),
      this.prisma.vehicleAvailability.findMany({ where: ids(freePairs), include: { ...AVAILABILITY_INCLUDE, ...PARTY_INCLUDE } }),
    ]);
    const tripById = new Map(trips.map((t) => [t.id, t]));
    const freeById = new Map(free.map((a) => [a.id, a]));
    const allowed = (s: TripRow | AvailabilityRow) =>
      s.carrierUserId !== r.customerId && (s.company ? s.company.status === 'VERIFIED' : s.carrier?.status === 'ACTIVE' && s.carrier.carrierProfile?.status === 'VERIFIED');
    return [
      ...freePairs.flatMap((pair): Candidate[] => {
        const source = freeById.get(pair.source_id);
        const reasons = source && allowed(source) ? this.evaluateAvailability(source, r, pair) : null;
        return source && reasons ? [{ kind: 'availability', source, reasons }] : [];
      }),
      ...tripPairs.flatMap((pair): Candidate[] => {
        const source = tripById.get(pair.source_id);
        const reasons = source && allowed(source) ? this.evaluateTrip(source, r, pair) : null;
        return source && reasons ? [{ kind: 'trip', source, reasons }] : [];
      }),
    ];
  }

  /** The carriers to tell about a request, one entry per party. */
  async partiesFor(r: FullRequest): Promise<Party[]> {
    const parties = new Map<string, Party>();
    for (const { source: s } of await this.candidates(r)) parties.set(s.companyId ?? s.carrierUserId!, { carrierUserId: s.carrierUserId, companyId: s.companyId });
    return [...parties.values()];
  }

  /** Customer: free vehicles nearby and announced trips passing by. Shown with reasons; not a booking. */
  async forRequest(user: AuthUser, requestId: string) {
    const r = await this.prisma.transportRequest.findUnique({ where: { id: requestId }, include: FULL_INCLUDE });
    const staff = user.roles.includes('ADMIN') || user.roles.includes('SUPPORT');
    if (!r || (r.customerId !== user.id && !staff)) throw new NotFoundException('request_not_found');
    const items = (await this.candidates(r)).map(({ kind, source: s, reasons }) => {
      const common = {
        id: s.id,
        carrier: s.company
          ? { kind: 'company' as const, name: s.company.tradeName ?? s.company.legalName, verified: true }
          : { kind: 'carrier' as const, name: s.carrier?.carrierProfile?.displayName ?? s.carrier?.fullName ?? '—', verified: true },
        vehicle: { category: s.vehicle.category, refrigerated: s.vehicle.refrigerated },
        reasons,
      };
      if (kind === 'availability') {
        return { kind, ...common, origin: cityView(s.city), destination: s.destination && cityView(s.destination), availableFrom: s.availableFrom, availableUntil: s.availableUntil, isReturn: false };
      }
      return { kind, tripId: s.id, ...common, origin: cityView(s.origin), destination: cityView(s.destination), departureDate: isoDate(s.departureDate), flexibleDays: s.flexibleDays, isReturn: s.isReturn };
    });
    return { items, corridorKm: this.env.MATCH_CORRIDOR_KM };
  }

  private async companyUserIds(companyId: string): Promise<string[]> {
    const members = await this.prisma.companyMember.findMany({ where: { companyId, status: 'ACTIVE' }, select: { userId: true } });
    return members.map((m) => m.userId);
  }
}
