import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { cargoFit, moroccoToday, tripProblems, type FitNote } from '@alocamio/shared';
import { Prisma, type Vehicle } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { ENV, Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { FULL_INCLUDE, RequestsService, type FullRequest } from '../requests/requests.service';
import { PartiesService } from '../offers/parties.service';
import { TRIP_INCLUDE, isoDate, tripView } from '../offers/trips.service';

interface PairRow {
  trip_id: string;
  request_id: string;
  pickup_off_m: number;
  dropoff_off_m: number;
}

export type MatchReason =
  | { code: 'on_route'; pickupOffKm: number; dropoffOffKm: number }
  | { code: 'dates_compatible' }
  | { code: 'capacity_available'; availableKg: number; loadKg: number }
  | { code: 'vehicle_fits'; notes: FitNote[] }
  | { code: 'category_accepted' }
  | { code: 'return_trip' };

/** Off-route distances are rounded to 5 km so they never pinpoint a customer's address. */
const roundKm = (m: number) => Math.max(0, Math.round(m / 5000) * 5);
const OPEN_STATUSES = Prisma.sql`('PUBLISHED','OFFERS_RECEIVED','NEGOTIATING')`;

/**
 * Deterministic return/trip matching (spec §8). A request matches a trip when its pickup and drop-off both lie
 * within the corridor around the trip's route, in the travel direction. The route joins the trip's
 * cities in order (origin, cities passed through, destination); without any in between it is a straight line. Also, dates overlap, the remaining
 * capacity, accepted cargo and the vehicle all fit. Every match carries its reasons. A match is not a promise.
 */
@Injectable()
export class MatchingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: RequestsService,
    private readonly parties: PartiesService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** PostGIS pre-filter. Coordinates: exact pins when given, otherwise city centres. */
  private pairs(filter: Prisma.Sql): Promise<PairRow[]> {
    const margin = this.env.MATCH_CORRIDOR_KM * 1000;
    return this.prisma.$queryRaw<PairRow[]>`
      WITH t AS (
        SELECT tr.id,
               (SELECT gis.ST_MakeLine(gis.ST_SetSRID(gis.ST_MakePoint(c.lng, c.lat), 4326) ORDER BY s.pos)
                FROM (
                  SELECT -1 AS pos, tr.origin_city_id AS city_id
                  UNION ALL SELECT ts.position, ts.city_id FROM trip_stops ts WHERE ts.trip_id = tr.id
                  UNION ALL SELECT 32767, tr.destination_city_id
                ) s JOIN cities c ON c.id = s.city_id) AS line
        FROM trips tr
        WHERE tr.status = 'OPEN'
      ), r AS (
        SELECT q.id,
               gis.ST_SetSRID(gis.ST_MakePoint(COALESCE(q.pickup_lng, pc.lng), COALESCE(q.pickup_lat, pc.lat)), 4326) AS p,
               gis.ST_SetSRID(gis.ST_MakePoint(COALESCE(q.dropoff_lng, dc.lng), COALESCE(q.dropoff_lat, dc.lat)), 4326) AS d
        FROM transport_requests q JOIN cities pc ON pc.id = q.pickup_city_id JOIN cities dc ON dc.id = q.dropoff_city_id
        WHERE q.status IN ${OPEN_STATUSES}
      )
      SELECT * FROM (
      SELECT t.id AS trip_id, r.id AS request_id,
             gis.ST_Distance(r.p::gis.geography, t.line::gis.geography) AS pickup_off_m,
             gis.ST_Distance(r.d::gis.geography, t.line::gis.geography) AS dropoff_off_m
      FROM t CROSS JOIN r
      WHERE ${filter}
        AND gis.ST_DWithin(r.p::gis.geography, t.line::gis.geography, ${margin})
        AND gis.ST_DWithin(r.d::gis.geography, t.line::gis.geography, ${margin})
        AND gis.ST_LineLocatePoint(t.line, r.p) < gis.ST_LineLocatePoint(t.line, r.d)
      ) m
      ORDER BY m.pickup_off_m + m.dropoff_off_m
      LIMIT 200`;
  }

  private evaluate(trip: { status: string; departureDate: Date; flexibleDays: number; capacityKg: number; reservedKg: number; acceptedCategories: string[]; isReturn: boolean }, vehicle: Vehicle, r: FullRequest, pair: PairRow) {
    if (!r.pickupDate) return null;
    const load = { pickupDate: isoDate(r.pickupDate), flexibleDays: r.flexibleDays, totalWeightKg: r.totalWeightKg, categories: r.items.map((i) => i.category) };
    if (tripProblems({ ...trip, departureDate: isoDate(trip.departureDate) }, load).length) return null;
    const fit = cargoFit(vehicle, { preferredVehicleCategory: r.preferredVehicleCategory, items: r.items });
    if (!fit.fits) return null;
    const reasons: MatchReason[] = [
      { code: 'on_route', pickupOffKm: roundKm(pair.pickup_off_m), dropoffOffKm: roundKm(pair.dropoff_off_m) },
      { code: 'dates_compatible' },
      { code: 'capacity_available', availableKg: trip.capacityKg - trip.reservedKg, loadKg: r.totalWeightKg },
      { code: 'vehicle_fits', notes: fit.notes },
    ];
    if (trip.acceptedCategories.length) reasons.push({ code: 'category_accepted' });
    if (trip.isReturn) reasons.push({ code: 'return_trip' });
    return reasons;
  }

  /** Carrier: open requests that fit one of its own trips (spec test 5). */
  async forTrip(user: AuthUser, tripId: string) {
    const trip = await this.prisma.trip.findFirst({
      where: { id: tripId, ...(await this.parties.scope(user)) },
      include: TRIP_INCLUDE,
    });
    if (!trip) throw new NotFoundException('trip_not_found');
    if (trip.status !== 'OPEN') throw new ConflictException('trip_not_open');

    const pairs = await this.pairs(Prisma.sql`t.id = ${tripId}::uuid`);
    const requests = await this.prisma.transportRequest.findMany({ where: { id: { in: pairs.map((p) => p.request_id) } }, include: FULL_INCLUDE });
    const byId = new Map(requests.map((r) => [r.id, r]));
    const today = moroccoToday();
    const excluded = new Set([trip.carrierUserId, ...(trip.companyId ? await this.companyUserIds(trip.companyId) : [])]);

    const items = pairs.flatMap((pair) => {
      const r = byId.get(pair.request_id);
      if (!r || excluded.has(r.customerId) || !this.requests.isOpenAndCurrent(r, today)) return [];
      const reasons = this.evaluate(trip, trip.vehicle, r, pair);
      if (!reasons) return [];
      const { media: _m, ...summary } = this.requests.carrierView(r);
      return [{ request: { ...summary, mediaCount: r.media.length }, reasons }];
    });
    return { trip: tripView(trip), items, corridorKm: this.env.MATCH_CORRIDOR_KM };
  }

  /** Customer: carriers whose announced trips pass by this request. Shown with reasons; not a booking. */
  async forRequest(user: AuthUser, requestId: string) {
    const r = await this.prisma.transportRequest.findUnique({ where: { id: requestId }, include: FULL_INCLUDE });
    const staff = user.roles.includes('ADMIN') || user.roles.includes('SUPPORT');
    if (!r || (r.customerId !== user.id && !staff)) throw new NotFoundException('request_not_found');
    if (!this.requests.isOpenAndCurrent(r, moroccoToday())) return { items: [], corridorKm: this.env.MATCH_CORRIDOR_KM };

    const pairs = await this.pairs(Prisma.sql`r.id = ${requestId}::uuid`);
    const trips = await this.prisma.trip.findMany({
      where: { id: { in: pairs.map((p) => p.trip_id) }, vehicle: { status: 'VERIFIED' } },
      include: {
        vehicle: true,
        origin: true,
        destination: true,
        carrier: { select: { id: true, fullName: true, carrierProfile: { select: { displayName: true, status: true } } } },
        company: { select: { legalName: true, tradeName: true, status: true } },
      },
    });
    const byId = new Map(trips.map((t) => [t.id, t]));
    const items = pairs.flatMap((pair) => {
      const t = byId.get(pair.trip_id);
      if (!t || t.carrierUserId === r.customerId) return [];
      // Only carriers who could actually make an offer are shown.
      const verified = t.company ? t.company.status === 'VERIFIED' : t.carrier?.carrierProfile?.status === 'VERIFIED';
      if (!verified) return [];
      const reasons = this.evaluate(t, t.vehicle, r, pair);
      if (!reasons) return [];
      return [
        {
          tripId: t.id,
          carrier: t.company
            ? { kind: 'company' as const, name: t.company.tradeName ?? t.company.legalName, verified: true }
            : { kind: 'carrier' as const, name: t.carrier?.carrierProfile?.displayName ?? t.carrier?.fullName ?? '—', verified: true },
          vehicle: { category: t.vehicle.category, refrigerated: t.vehicle.refrigerated },
          origin: { id: t.origin.id, slug: t.origin.slug, nameAr: t.origin.nameAr, nameFr: t.origin.nameFr },
          destination: { id: t.destination.id, slug: t.destination.slug, nameAr: t.destination.nameAr, nameFr: t.destination.nameFr },
          departureDate: isoDate(t.departureDate),
          flexibleDays: t.flexibleDays,
          isReturn: t.isReturn,
          reasons,
        },
      ];
    });
    return { items, corridorKm: this.env.MATCH_CORRIDOR_KM };
  }

  private async companyUserIds(companyId: string): Promise<string[]> {
    const members = await this.prisma.companyMember.findMany({ where: { companyId, status: 'ACTIVE' }, select: { userId: true } });
    return members.map((m) => m.userId);
  }
}
