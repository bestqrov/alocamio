import { peakLoad, type RouteLoad } from '@alocamio/shared';
import { Prisma } from '../generated/prisma/client';

type Tx = Prisma.TransactionClient;
export type LoadSource = { tripId: string } | { availabilityId: string };

/** Bookings that take room on a trip. Only cancelled ones give it back. */
export const LIVE_LOADS = { where: { cancelledAt: null, reservedKg: { gt: 0 } }, select: { reservedKg: true, routeFrom: true, routeTo: true } } as const satisfies Prisma.Trip$bookingsArgs;

export const routeLoads = (rows: readonly { reservedKg: number; routeFrom: number | null; routeTo: number | null }[]): RouteLoad[] =>
  rows.map((b) => ({ from: b.routeFrom, to: b.routeTo, kg: b.reservedKg }));

export const cityPoint = (alias: string) => Prisma.raw(`gis.ST_SetSRID(gis.ST_MakePoint(${alias}.lng, ${alias}.lat), 4326)`);

/** The road of the trip aliased "tr": its cities joined in order. */
export const TRIP_LINE = Prisma.sql`(SELECT gis.ST_MakeLine(${cityPoint('c')} ORDER BY s.pos)
  FROM (
    SELECT -1 AS pos, tr.origin_city_id AS city_id
    UNION ALL SELECT ts.position, ts.city_id FROM trip_stops ts WHERE ts.trip_id = tr.id
    UNION ALL SELECT 32767, tr.destination_city_id
  ) s JOIN cities c ON c.id = s.city_id)`;

async function lockTrip(tx: Tx, tripId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM trips WHERE id = ${tripId}::uuid FOR UPDATE`;
}

interface TripLoad {
  pickupCityId: number;
  dropoffCityId: number;
  kg: number;
}

/**
 * The stretch of the trip's road a load would use, and the heaviest total already on board there.
 * City centres are used, so a load dropped in a city and another one picked up there never overlap.
 */
export async function roomOnTrip(tx: Tx, tripId: string, load: Omit<TripLoad, 'kg'>) {
  const [at] = await tx.$queryRaw<{ a: number; b: number }[]>`
    SELECT gis.ST_LineLocatePoint(l.line, ${cityPoint('pc')}) AS a, gis.ST_LineLocatePoint(l.line, ${cityPoint('dc')}) AS b
    FROM (SELECT ${TRIP_LINE} AS line FROM trips tr WHERE tr.id = ${tripId}::uuid) l,
         cities pc, cities dc WHERE pc.id = ${load.pickupCityId} AND dc.id = ${load.dropoffCityId}`;
  const segment = at && at.a < at.b ? { routeFrom: at.a, routeTo: at.b } : { routeFrom: 0, routeTo: 1 };
  const trip = await tx.trip.findUniqueOrThrow({ where: { id: tripId }, select: { capacityKg: true, bookings: LIVE_LOADS } });
  const loads = routeLoads(trip.bookings);
  return { segment, loads, onBoardKg: peakLoad(loads, segment.routeFrom, segment.routeTo), capacityKg: trip.capacityKg };
}

/** Takes room on a trip, or returns null when it is full on that stretch. The trip row stays locked: two acceptances at once are checked one after the other. */
export async function reserveOnTrip(tx: Tx, tripId: string, load: TripLoad): Promise<{ routeFrom: number; routeTo: number } | null> {
  await lockTrip(tx, tripId);
  const { segment, loads, onBoardKg, capacityKg } = await roomOnTrip(tx, tripId, load);
  if (onBoardKg + load.kg > capacityKg) return null;
  await tx.trip.update({ where: { id: tripId }, data: { reservedKg: peakLoad([...loads, { from: segment.routeFrom, to: segment.routeTo, kg: load.kg }]) } });
  return segment;
}

/** Gives back the room of a cancelled booking. Call it once the booking is marked as cancelled. */
export async function releaseLoad(tx: Tx, b: { tripId: string | null; availabilityId: string | null; reservedKg: number }): Promise<void> {
  if (b.reservedKg <= 0) return;
  if (b.tripId) {
    await lockTrip(tx, b.tripId);
    const { bookings } = await tx.trip.findUniqueOrThrow({ where: { id: b.tripId }, select: { bookings: LIVE_LOADS } });
    await tx.trip.update({ where: { id: b.tripId }, data: { reservedKg: peakLoad(routeLoads(bookings)) } });
  }
  if (b.availabilityId) {
    await tx.$executeRaw`UPDATE vehicle_availabilities SET reserved_kg = GREATEST(0, reserved_kg - ${b.reservedKg}), updated_at = now() WHERE id = ${b.availabilityId}::uuid`;
  }
}

/** Offers are locked before their trip or vehicle, in the same order as an acceptance. */
export async function lockLinkedOffers(tx: Tx, source: LoadSource): Promise<void> {
  const column = 'tripId' in source ? Prisma.sql`trip_id = ${source.tripId}::uuid` : Prisma.sql`availability_id = ${source.availabilityId}::uuid`;
  await tx.$queryRaw`SELECT id FROM offers WHERE ${column} AND status = 'PENDING' ORDER BY id FOR UPDATE`;
}

/** Closes the pending offers that relied on a trip or vehicle no longer on offer. */
export async function closeLinkedOffers(tx: Tx, source: LoadSource, actorId: string, reason: string): Promise<number> {
  const pending = await tx.offer.findMany({ where: { ...source, status: 'PENDING' }, select: { id: true } });
  if (!pending.length) return 0;
  await tx.offer.updateMany({ where: { id: { in: pending.map((o) => o.id) } }, data: { status: 'CLOSED' } });
  await tx.offerEvent.createMany({ data: pending.map((o) => ({ offerId: o.id, type: 'CLOSED' as const, actorId, data: { reason } })) });
  return pending.length;
}
