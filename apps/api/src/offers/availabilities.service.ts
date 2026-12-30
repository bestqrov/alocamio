import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { z } from 'zod';
import { MAX_AVAILABILITY_LEAD_DAYS, MAX_CITY_POSITION_KM, geoKm, redactContacts, type Pagination, type createAvailabilitySchema, type updateAvailabilitySchema } from '@alocamio/shared';
import { Prisma, type City, type Vehicle, type VehicleAvailability } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestsService } from '../requests/requests.service';
import { PartiesService, partyOf } from './parties.service';
import { TripsService, cityView } from './trips.service';
import { closeLinkedOffers, lockLinkedOffers } from './capacity';

type Create = z.output<typeof createAvailabilitySchema>;
type Update = z.output<typeof updateAvailabilitySchema>;
type FullAvailability = VehicleAvailability & { vehicle: Vehicle; city: City; destination: City | null };

export const AVAILABILITY_INCLUDE = { vehicle: true, city: true, destination: true } as const satisfies Prisma.VehicleAvailabilityInclude;
const HOUR = 3_600_000;
const SWEEP_EVERY_MS = 5 * 60_000;
/** About 1 km: enough to match, not enough to point at a home or a parking place. */
const coarse = (v: number) => Math.round(v * 100) / 100;

/**
 * Vehicles free to load now. The position is what the carrier chose to give at that moment: a city, and optionally the
 * phone's position once, rounded. It is never followed, never shown to customers, and erased when the announcement ends.
 */
@Injectable()
export class AvailabilitiesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(AvailabilitiesService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly parties: PartiesService,
    private readonly requests: RequestsService,
    private readonly trips: TripsService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      this.sweep().catch((e: Error) => this.log.warn(`availability sweep failed: ${e.message}`));
    }, SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Ends what has run out. Until then it is already treated as ended everywhere. */
  async sweep(now = new Date()): Promise<number> {
    const { count } = await this.prisma.vehicleAvailability.updateMany({ where: { status: 'ACTIVE', availableUntil: { lte: now } }, data: { status: 'ENDED', endedAt: now, lat: null, lng: null } });
    return count;
  }

  async view(a: FullAvailability) {
    const cities = a.viaCityIds.length ? new Map((await this.requests.cities()).map((c) => [c.id, c])) : null;
    return {
      id: a.id,
      status: a.status === 'ACTIVE' && a.availableUntil <= new Date() ? ('ENDED' as const) : a.status,
      city: cityView(a.city),
      hasPosition: a.lat !== null,
      destination: a.destination && cityView(a.destination),
      via: a.viaCityIds.flatMap((id) => cities?.get(id) ?? []).map(cityView),
      maxDetourKm: a.maxDetourKm,
      capacityKg: a.capacityKg,
      reservedKg: a.reservedKg,
      availableKg: a.capacityKg - a.reservedKg,
      acceptedCategories: a.acceptedCategories,
      availableFrom: a.availableFrom,
      availableUntil: a.availableUntil,
      notes: a.notes,
      vehicle: { id: a.vehicle.id, category: a.vehicle.category, plateNumber: a.vehicle.plateNumber, maxWeightKg: a.vehicle.maxWeightKg, refrigerated: a.vehicle.refrigerated },
      createdAt: a.createdAt,
    };
  }

  /** Checks the place and the direction; returns the cities passed through. */
  private async place(cityId: number, destinationCityId: number | null, viaCityIds: number[] | undefined, at: { lat: number; lng: number } | null): Promise<number[]> {
    const here = (await this.requests.cities()).find((c) => c.id === cityId);
    if (!here) throw new BadRequestException('unknown_city');
    if (at && geoKm(here, at) > MAX_CITY_POSITION_KM) throw new BadRequestException('position_far_from_city');
    if (!destinationCityId) return [];
    if (destinationCityId === cityId) throw new BadRequestException('same_origin_destination');
    const all = [cityId, ...(viaCityIds ?? []), destinationCityId];
    if (new Set(all).size !== all.length) throw new BadRequestException('route_city_repeated');
    return this.trips.route(cityId, destinationCityId, viaCityIds);
  }

  async create(user: AuthUser, ip: string | null, d: Create) {
    const vehicle = await this.parties.eligibleVehicle(user, d.vehicleId);
    const capacityKg = d.capacityKg ?? vehicle.maxWeightKg;
    if (capacityKg > vehicle.maxWeightKg) throw new BadRequestException('capacity_exceeds_vehicle');
    const now = Date.now();
    const from = Math.max(now, d.availableFrom ? Date.parse(d.availableFrom) : now);
    if (from > now + MAX_AVAILABILITY_LEAD_DAYS * 24 * HOUR) throw new BadRequestException('availability_too_far');
    const at = d.lat != null && d.lng != null ? { lat: coarse(d.lat), lng: coarse(d.lng) } : null;
    const destinationCityId = d.destinationCityId ?? null;
    const via = await this.place(d.cityId, destinationCityId, d.viaCityIds, at);
    try {
      const a = await this.prisma.$transaction(async (tx) => {
        const stamp = new Date();
        await tx.vehicleAvailability.updateMany({ where: { vehicleId: vehicle.id, status: 'ACTIVE', availableUntil: { lte: stamp } }, data: { status: 'ENDED', endedAt: stamp, lat: null, lng: null } });
        const created = await tx.vehicleAvailability.create({
          data: {
            ...partyOf(vehicle),
            vehicleId: vehicle.id,
            createdById: user.id,
            cityId: d.cityId,
            lat: at?.lat ?? null,
            lng: at?.lng ?? null,
            destinationCityId,
            viaCityIds: via,
            maxDetourKm: d.maxDetourKm,
            capacityKg,
            acceptedCategories: [...new Set(d.acceptedCategories)],
            availableFrom: new Date(from),
            availableUntil: new Date(from + d.hours * HOUR),
            notes: d.notes ? redactContacts(d.notes) : null,
          },
          include: AVAILABILITY_INCLUDE,
        });
        await this.audit.log({ action: 'availability.created', actorId: user.id, entityType: 'availability', entityId: created.id, metadata: { hours: d.hours }, ip }, tx);
        return created;
      });
      return this.view(a);
    } catch (e) {
      // One active announcement per vehicle, guaranteed by a unique index.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('availability_exists');
      throw e;
    }
  }

  async mine(user: AuthUser, q: Pagination) {
    const where = await this.parties.scope(user);
    const [rows, total] = await this.prisma.$transaction([
      // ACTIVE is declared before ENDED, so it sorts first.
      this.prisma.vehicleAvailability.findMany({ where, include: AVAILABILITY_INCLUDE, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.vehicleAvailability.count({ where }),
    ]);
    return { items: await Promise.all(rows.map((a) => this.view(a))), page: q.page, pageSize: q.pageSize, total };
  }

  /** Locks the announcement (after its offers); 404 if the user does not manage it, 409 once it was ended. */
  private async lockActive(tx: Prisma.TransactionClient, scope: Prisma.VehicleAvailabilityWhereInput, id: string): Promise<FullAvailability> {
    await lockLinkedOffers(tx, { availabilityId: id });
    await tx.$queryRaw`SELECT id FROM vehicle_availabilities WHERE id = ${id}::uuid FOR UPDATE`;
    const cur = await tx.vehicleAvailability.findFirst({ where: { id, ...scope }, include: AVAILABILITY_INCLUDE });
    if (!cur) throw new NotFoundException('availability_not_found');
    if (cur.status !== 'ACTIVE') throw new ConflictException('availability_not_active');
    return cur;
  }

  async update(user: AuthUser, ip: string | null, id: string, d: Update) {
    const scope = await this.parties.scope(user);
    const a = await this.prisma.$transaction(async (tx) => {
      const cur = await this.lockActive(tx, scope, id);
      if (d.hours === undefined && cur.availableUntil <= new Date()) throw new ConflictException('availability_not_active');
      if (d.capacityKg !== undefined) {
        if (d.capacityKg > cur.vehicle.maxWeightKg) throw new BadRequestException('capacity_exceeds_vehicle');
        if (d.capacityKg < cur.reservedKg) throw new ConflictException('capacity_below_reserved');
      }
      const cityId = d.cityId ?? cur.cityId;
      const destinationCityId = d.destinationCityId === undefined ? cur.destinationCityId : d.destinationCityId;
      const moved = cityId !== cur.cityId || d.lat !== undefined;
      const at = moved ? (d.lat != null && d.lng != null ? { lat: coarse(d.lat), lng: coarse(d.lng) } : null) : cur.lat !== null && cur.lng !== null ? { lat: cur.lat, lng: cur.lng } : null;
      const rerouted = moved || destinationCityId !== cur.destinationCityId || d.viaCityIds !== undefined;
      const via = rerouted ? await this.place(cityId, destinationCityId, d.viaCityIds, at) : cur.viaCityIds;
      const start = Math.max(Date.now(), cur.availableFrom.getTime());
      const updated = await tx.vehicleAvailability.update({
        where: { id },
        data: {
          cityId,
          lat: at?.lat ?? null,
          lng: at?.lng ?? null,
          destinationCityId,
          viaCityIds: via,
          ...(d.maxDetourKm !== undefined ? { maxDetourKm: d.maxDetourKm } : {}),
          ...(d.capacityKg !== undefined ? { capacityKg: d.capacityKg } : {}),
          ...(d.acceptedCategories ? { acceptedCategories: [...new Set(d.acceptedCategories)] } : {}),
          ...(d.hours !== undefined ? { availableUntil: new Date(start + d.hours * HOUR) } : {}),
          ...(d.notes !== undefined ? { notes: d.notes ? redactContacts(d.notes) : null } : {}),
        },
        include: AVAILABILITY_INCLUDE,
      });
      await this.audit.log({ action: 'availability.updated', actorId: user.id, entityType: 'availability', entityId: id, metadata: { fields: Object.keys(d) }, ip }, tx);
      return updated;
    });
    return this.view(a);
  }

  /** The vehicle is no longer free: its pending offers are closed at once. */
  async end(user: AuthUser, ip: string | null, id: string) {
    const scope = await this.parties.scope(user);
    const a = await this.prisma.$transaction(async (tx) => {
      await this.lockActive(tx, scope, id);
      const closedOffers = await closeLinkedOffers(tx, { availabilityId: id }, user.id, 'availability_ended');
      const ended = await tx.vehicleAvailability.update({ where: { id }, data: { status: 'ENDED', endedAt: new Date(), lat: null, lng: null }, include: AVAILABILITY_INCLUDE });
      await this.audit.log({ action: 'availability.ended', actorId: user.id, entityType: 'availability', entityId: id, metadata: { closedOffers }, ip }, tx);
      return ended;
    });
    return this.view(a);
  }
}
