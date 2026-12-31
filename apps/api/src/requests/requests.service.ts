import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import {
  MAX_CITY_POSITION_KM,
  OPEN_REQUEST_STATUSES,
  cargoFit,
  geoKm,
  inWorkArea,
  moroccoToday,
  publishProblems,
  redactContacts,
  serviceTypeOf,
  type CargoItem as CargoItemInput,
  type Pagination,
  type RequestDraft,
  type GeoPoint,
  type ServiceType,
} from '@alocamio/shared';
import type { CargoItem, City, MediaAsset, MovingDetails, Prisma, RequestStatus, TransportRequest, Vehicle } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { MANAGER_ROLES } from '../companies/membership.service';
import { RequestStateService } from './request-state.service';
import { closePendingOffers } from './close-offers';
import { PricingService, priceInput, type EstimateView } from '../pricing/pricing.service';

export type FullRequest = TransportRequest & { items: CargoItem[]; media: MediaAsset[]; moving: MovingDetails | null; pickupCity: City | null; dropoffCity: City | null };

export const FULL_INCLUDE = {
  items: { orderBy: { position: 'asc' } },
  media: { orderBy: { createdAt: 'asc' } },
  moving: true,
  pickupCity: true,
  dropoffCity: true,
} as const satisfies Prisma.TransportRequestInclude;

/** Statuses a customer can still cancel by themselves in this phase (after booking: Phase 7 rules). */
const CUSTOMER_CANCELLABLE: RequestStatus[] = ['DRAFT', 'PUBLISHED', 'OFFERS_RECEIVED', 'NEGOTIATING'];
/** How many upcoming open requests the feed scans before filtering by vehicle fit. */
const FEED_SCAN_LIMIT = 500;

const toDate = (s: string | null | undefined): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);
const fromDate = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
const addDays = (s: string, n: number): string => new Date(Date.parse(`${s}T00:00:00.000Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The exact place when given, else the city centre. */
export const pickupPoint = (r: FullRequest): GeoPoint | null => (r.pickupLat != null && r.pickupLng != null ? { lat: r.pickupLat, lng: r.pickupLng } : r.pickupCity);
const city = (c: City | null) => (c ? { id: c.id, slug: c.slug, nameAr: c.nameAr, nameFr: c.nameFr } : null);

function itemRows(items: CargoItemInput[]): Prisma.CargoItemCreateManyRequestInput[] {
  return items.map((i, position) => ({
    position,
    category: i.category,
    description: i.description,
    quantity: i.quantity,
    quantityUnit: i.quantityUnit,
    weightKg: i.weightKg,
    weightIsEstimate: i.weightIsEstimate,
    lengthCm: i.lengthCm ?? null,
    widthCm: i.widthCm ?? null,
    heightCm: i.heightCm ?? null,
    dimensionsAreEstimate: i.dimensionsAreEstimate,
    fragile: i.fragile,
    specialHandling: i.specialHandling ?? null,
    requiresRefrigeration: i.requiresRefrigeration,
    minTempC: i.minTempC ?? null,
    maxTempC: i.maxTempC ?? null,
  }));
}

function requestColumns(d: RequestDraft, serviceType: ServiceType | null) {
  return {
    serviceType,
    pickupCityId: d.pickupCityId ?? null,
    pickupAddress: d.pickupAddress ?? null,
    pickupLat: d.pickupLat ?? null,
    pickupLng: d.pickupLng ?? null,
    dropoffCityId: d.dropoffCityId ?? null,
    dropoffAddress: d.dropoffAddress ?? null,
    dropoffLat: d.dropoffLat ?? null,
    dropoffLng: d.dropoffLng ?? null,
    pickupDate: toDate(d.pickupDate),
    pickupTimeFrom: d.pickupTimeFrom ?? null,
    pickupTimeTo: d.pickupTimeTo ?? null,
    flexibleDays: d.flexibleDays,
    preferredVehicleCategory: d.preferredVehicleCategory ?? null,
    needsLoading: d.needsLoading,
    needsUnloading: d.needsUnloading,
    loadingBy: d.loadingBy ?? null,
    notes: d.notes ?? null,
    declaresRestrictedGoods: d.declaresRestrictedGoods,
    totalWeightKg: d.items.reduce((s, i) => s + i.weightKg, 0),
  };
}

/** Nothing here identifies the customer: a floor without its address is safe to show before a booking. */
export function movingView(m: MovingDetails | null) {
  if (!m) return null;
  const { requestId: _r, ...rest } = m;
  return rest;
}

const movingCreate = (d: RequestDraft) => (d.moving ? { moving: { create: d.moving } } : {});

function publicItem(i: CargoItem) {
  const { id: _id, requestId: _r, ...rest } = i;
  return rest;
}

/** Thin row → draft view for the shared publish rules. */
function asDraft(r: FullRequest): Partial<RequestDraft> {
  return {
    pickupCityId: r.pickupCityId,
    dropoffCityId: r.dropoffCityId,
    pickupDate: fromDate(r.pickupDate),
    preferredVehicleCategory: r.preferredVehicleCategory,
    needsLoading: r.needsLoading,
    needsUnloading: r.needsUnloading,
    loadingBy: r.loadingBy,
    declaresRestrictedGoods: r.declaresRestrictedGoods,
    items: r.items as unknown as RequestDraft['items'],
    moving: movingView(r.moving),
  };
}

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly state: RequestStateService,
    private readonly pricing: PricingService,
  ) {}

  /** Set by the matching module, which depends on this one: tells carriers about a request once it is published. */
  onPublished: ((requestId: string) => void) | null = null;

  private cityCache: City[] | null = null;

  async cities(): Promise<City[]> {
    this.cityCache ??= await this.prisma.city.findMany({ orderBy: { nameFr: 'asc' } });
    return this.cityCache;
  }

  /** Which services are open in each zone. Read fresh every time: an admin's change applies at once. */
  async openServices(): Promise<Map<string, ServiceType[]>> {
    const open = new Map<string, ServiceType[]>();
    for (const a of await this.prisma.serviceArea.findMany({ where: { enabled: true }, orderBy: { service: 'asc' } })) {
      open.set(a.zone, [...(open.get(a.zone) ?? []), a.service]);
    }
    return open;
  }

  /** Admin view: every zone with its cities and what is open there. */
  async serviceAreas() {
    const [cities, open] = await Promise.all([this.cities(), this.openServices()]);
    const zones = new Map<string, City[]>();
    for (const c of cities) zones.set(c.zone, [...(zones.get(c.zone) ?? []), c]);
    return [...zones].map(([zone, list]) => ({
      zone,
      // The zone's main city first.
      cities: list.sort((a, b) => Number(b.slug === zone) - Number(a.slug === zone)).map(city),
      services: open.get(zone) ?? [],
    }));
  }

  /** Requests already published are not touched: closing a service only stops new ones. */
  async setServiceArea(admin: AuthUser, ip: string | null, d: { zone: string; service: ServiceType; enabled: boolean }) {
    if (!(await this.cities()).some((c) => c.zone === d.zone)) throw new BadRequestException('unknown_city');
    await this.prisma.$transaction(async (tx) => {
      const data = { enabled: d.enabled, updatedById: admin.id };
      await tx.serviceArea.upsert({ where: { zone_service: { zone: d.zone, service: d.service } }, create: { zone: d.zone, service: d.service, ...data }, update: data });
      await this.audit.log({ action: 'admin.service.changed', actorId: admin.id, entityType: 'service_area', entityId: d.zone, metadata: { service: d.service, enabled: d.enabled }, ip }, tx);
    });
    return this.serviceAreas();
  }

  /** Checks the cities and derives the service from the route and the chosen vehicle. */
  private async serviceOf(d: RequestDraft): Promise<ServiceType | null> {
    const known = new Map((await this.cities()).map((c) => [c.id, c]));
    const at = (id: number | null | undefined) => {
      if (id == null) return null;
      const c = known.get(id);
      if (!c) throw new BadRequestException('unknown_city');
      return c;
    };
    const [from, to] = [at(d.pickupCityId), at(d.dropoffCityId)];
    const far = (c: City | null, lat?: number | null, lng?: number | null) => c && lat != null && lng != null && geoKm(c, { lat, lng }) > MAX_CITY_POSITION_KM;
    if (far(from, d.pickupLat, d.pickupLng) || far(to, d.dropoffLat, d.dropoffLng)) throw new BadRequestException('position_far_from_city');
    return serviceTypeOf(from, to, d.preferredVehicleCategory);
  }

  // ---------------------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------------------

  private media(m: MediaAsset[]) {
    return m.map((a) => ({
      id: a.id,
      kind: a.kind,
      mimeType: a.mimeType,
      width: a.width,
      height: a.height,
      durationSec: a.durationSec,
      url: `/api/v1/files/${this.storage.sign({ key: a.storageKey, mime: a.mimeType, filename: `media.${a.storageKey.split('.').pop()}` }).token}`,
      thumbUrl: a.thumbKey ? `/api/v1/files/${this.storage.sign({ key: a.thumbKey, mime: 'image/webp', filename: 'thumb.webp' }).token}` : null,
    }));
  }

  /** What the customer (and staff) see. */
  private ownerView(r: FullRequest) {
    return {
      id: r.id,
      status: r.status,
      serviceType: r.serviceType,
      pickupCity: city(r.pickupCity),
      pickupCityId: r.pickupCityId,
      pickupAddress: r.pickupAddress,
      pickupLat: r.pickupLat,
      pickupLng: r.pickupLng,
      dropoffCity: city(r.dropoffCity),
      dropoffCityId: r.dropoffCityId,
      dropoffAddress: r.dropoffAddress,
      dropoffLat: r.dropoffLat,
      dropoffLng: r.dropoffLng,
      pickupDate: fromDate(r.pickupDate),
      pickupTimeFrom: r.pickupTimeFrom,
      pickupTimeTo: r.pickupTimeTo,
      flexibleDays: r.flexibleDays,
      preferredVehicleCategory: r.preferredVehicleCategory,
      needsLoading: r.needsLoading,
      needsUnloading: r.needsUnloading,
      loadingBy: r.loadingBy,
      notes: r.notes,
      declaresRestrictedGoods: r.declaresRestrictedGoods,
      totalWeightKg: r.totalWeightKg,
      distanceKm: r.distanceKm,
      publishedAt: r.publishedAt,
      cancelledAt: r.cancelledAt,
      cancelReason: r.cancelReason,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      items: r.items.map(publicItem),
      moving: movingView(r.moving),
      media: this.media(r.media),
      problems: r.status === 'DRAFT' ? publishProblems(asDraft(r), moroccoToday()) : [],
    };
  }

  /**
   * What a carrier sees before any booking: route by city, dates, load and media.
   * No customer identity, no street address, no coordinates, and contact details are removed from every free text.
   */
  carrierView(r: FullRequest) {
    return {
      id: r.id,
      status: r.status,
      serviceType: r.serviceType,
      pickupCity: city(r.pickupCity),
      dropoffCity: city(r.dropoffCity),
      pickupDate: fromDate(r.pickupDate),
      pickupTimeFrom: r.pickupTimeFrom,
      pickupTimeTo: r.pickupTimeTo,
      flexibleDays: r.flexibleDays,
      preferredVehicleCategory: r.preferredVehicleCategory,
      needsLoading: r.needsLoading,
      needsUnloading: r.needsUnloading,
      loadingBy: r.loadingBy,
      notes: r.notes ? redactContacts(r.notes) : null,
      totalWeightKg: r.totalWeightKg,
      distanceKm: r.distanceKm,
      publishedAt: r.publishedAt,
      items: r.items.map((i) => ({ ...publicItem(i), description: redactContacts(i.description), specialHandling: i.specialHandling ? redactContacts(i.specialHandling) : null })),
      moving: movingView(r.moving),
      media: this.media(r.media),
    };
  }

  // ---------------------------------------------------------------------------
  // Customer actions
  // ---------------------------------------------------------------------------

  private requireCustomer(user: AuthUser): void {
    if (!user.roles.includes('CUSTOMER')) throw new ForbiddenException('customer_role_required');
  }

  /** Locks the customer's request row for the rest of the transaction; 404 if it is not theirs. */
  private async lockOwn(tx: Prisma.TransactionClient, user: AuthUser, id: string): Promise<{ status: RequestStatus }> {
    const rows = await tx.$queryRaw<{ status: RequestStatus; customer_id: string }[]>`
      SELECT status, customer_id FROM transport_requests WHERE id = ${id}::uuid FOR UPDATE`;
    const row = rows[0];
    if (!row || row.customer_id !== user.id) throw new NotFoundException('request_not_found');
    return { status: row.status };
  }

  private async loadFull(db: Prisma.TransactionClient | PrismaService, id: string): Promise<FullRequest> {
    const r = await db.transportRequest.findUnique({ where: { id }, include: FULL_INCLUDE });
    if (!r) throw new NotFoundException('request_not_found');
    return r;
  }

  /** `within` runs in the same transaction (e.g. to mark the voice note it came from as confirmed). */
  async create(user: AuthUser, ip: string | null, d: RequestDraft, within?: (tx: Prisma.TransactionClient, requestId: string) => Promise<void>) {
    this.requireCustomer(user);
    const serviceType = await this.serviceOf(d);
    const r = await this.prisma.$transaction(async (tx) => {
      const created = await tx.transportRequest.create({
        data: { ...requestColumns(d, serviceType), customerId: user.id, items: { createMany: { data: itemRows(d.items) } }, ...movingCreate(d) },
      });
      await tx.requestStatusEvent.create({ data: { requestId: created.id, fromStatus: null, toStatus: 'DRAFT', actorId: user.id } });
      await this.audit.log({ action: 'request.created', actorId: user.id, entityType: 'request', entityId: created.id, ip }, tx);
      if (within) await within(tx, created.id);
      return this.loadFull(tx, created.id);
    });
    return this.ownerView(r);
  }

  /** Replaces the whole draft (including its items). Only drafts are editable. */
  async update(user: AuthUser, ip: string | null, id: string, d: RequestDraft) {
    const serviceType = await this.serviceOf(d);
    const r = await this.prisma.$transaction(async (tx) => {
      const { status } = await this.lockOwn(tx, user, id);
      if (status !== 'DRAFT') throw new ConflictException('request_not_editable');
      await tx.cargoItem.deleteMany({ where: { requestId: id } });
      await tx.movingDetails.deleteMany({ where: { requestId: id } });
      await tx.transportRequest.update({ where: { id }, data: { ...requestColumns(d, serviceType), items: { createMany: { data: itemRows(d.items) } }, ...movingCreate(d) } });
      await this.audit.log({ action: 'request.updated', actorId: user.id, entityType: 'request', entityId: id, ip }, tx);
      return this.loadFull(tx, id);
    });
    return this.ownerView(r);
  }

  async publish(user: AuthUser, ip: string | null, id: string) {
    const r = await this.prisma.$transaction(async (tx) => {
      const { status } = await this.lockOwn(tx, user, id);
      if (status !== 'DRAFT') throw new ConflictException('invalid_status_transition');
      const current = await this.loadFull(tx, id);
      const problems = publishProblems(asDraft(current), moroccoToday());
      if (problems.length) throw new UnprocessableEntityException({ message: 'request_incomplete', problems });

      const area = await tx.serviceArea.findUnique({ where: { zone_service: { zone: current.pickupCity!.zone, service: current.serviceType! } } });
      if (!area?.enabled) throw new ConflictException('service_not_available');

      const distanceKm = await this.distanceKm(tx, current);
      await this.state.transition(tx, {
        requestId: id,
        from: 'DRAFT',
        to: 'PUBLISHED',
        actor: 'customer',
        actorId: user.id,
        data: { publishedAt: new Date(), distanceKm },
      });
      // The reference price shown to both sides is stored with its rules version and inputs.
      await this.pricing.record(tx, id, priceInput(current, distanceKm));
      await this.audit.log({ action: 'request.published', actorId: user.id, entityType: 'request', entityId: id, metadata: { distanceKm }, ip }, tx);
      return this.loadFull(tx, id);
    });
    this.onPublished?.(id);
    return this.ownerView(r);
  }

  /** Straight-line distance (PostGIS geography), from exact pins when given, else city centres. */
  async distanceKm(tx: Prisma.TransactionClient | PrismaService, r: FullRequest): Promise<number | null> {
    const from = pickupPoint(r);
    const to = r.dropoffLat != null && r.dropoffLng != null ? { lat: r.dropoffLat, lng: r.dropoffLng } : r.dropoffCity;
    if (!from || !to) return null;
    const rows = await tx.$queryRaw<{ km: number }[]>`
      SELECT round(gis.ST_Distance(
        gis.ST_SetSRID(gis.ST_MakePoint(${from.lng}, ${from.lat}), 4326)::gis.geography,
        gis.ST_SetSRID(gis.ST_MakePoint(${to.lng}, ${to.lat}), 4326)::gis.geography) / 1000)::int AS km`;
    return rows[0]?.km ?? null;
  }

  async cancel(user: AuthUser, ip: string | null, id: string, reason: string) {
    const r = await this.prisma.$transaction(async (tx) => {
      const { status } = await this.lockOwn(tx, user, id);
      if (!CUSTOMER_CANCELLABLE.includes(status)) throw new ConflictException('invalid_status_transition');
      await this.state.transition(tx, {
        requestId: id,
        from: CUSTOMER_CANCELLABLE,
        to: 'CANCELLED',
        actor: 'customer',
        actorId: user.id,
        reason,
        data: { cancelledAt: new Date(), cancelReason: reason },
      });
      const closedOffers = await closePendingOffers(tx, id, user.id, 'request_cancelled');
      await this.audit.log({ action: 'request.cancelled', actorId: user.id, entityType: 'request', entityId: id, metadata: { from: status, closedOffers }, ip }, tx);
      return this.loadFull(tx, id);
    });
    return this.ownerView(r);
  }

  /** Drafts were never visible to anyone else, so they can be deleted outright (with their files). */
  async deleteDraft(user: AuthUser, ip: string | null, id: string): Promise<void> {
    const keys = await this.prisma.$transaction(async (tx) => {
      const { status } = await this.lockOwn(tx, user, id);
      if (status !== 'DRAFT') throw new ConflictException('request_not_editable');
      const media = await tx.mediaAsset.findMany({ where: { requestId: id } });
      await tx.mediaAsset.deleteMany({ where: { requestId: id } });
      await tx.transportRequest.delete({ where: { id } });
      await this.audit.log({ action: 'request.deleted', actorId: user.id, entityType: 'request', entityId: id, ip }, tx);
      return media.flatMap((m) => [m.storageKey, ...(m.thumbKey ? [m.thumbKey] : [])]);
    });
    await Promise.all(keys.map((k) => this.storage.delete(k).catch(() => undefined)));
  }

  async mine(user: AuthUser, p: Pagination & { status?: RequestStatus }) {
    const where: Prisma.TransportRequestWhereInput = { customerId: user.id, ...(p.status ? { status: p.status } : {}) };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.transportRequest.findMany({
        where,
        include: { pickupCity: true, dropoffCity: true, _count: { select: { items: true, media: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (p.page - 1) * p.pageSize,
        take: p.pageSize,
      }),
      this.prisma.transportRequest.count({ where }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        status: r.status,
        serviceType: r.serviceType,
        pickupCity: city(r.pickupCity),
        dropoffCity: city(r.dropoffCity),
        pickupDate: fromDate(r.pickupDate),
        totalWeightKg: r.totalWeightKg,
        itemCount: r._count.items,
        mediaCount: r._count.media,
        createdAt: r.createdAt,
      })),
      page: p.page,
      pageSize: p.pageSize,
      total,
    };
  }

  // ---------------------------------------------------------------------------
  // Carrier side
  // ---------------------------------------------------------------------------

  /**
   * Vehicles that make this user an eligible carrier: their own VERIFIED vehicles once their carrier profile is
   * VERIFIED, plus VERIFIED vehicles of VERIFIED companies where they are an active OWNER/MANAGER.
   */
  async eligibleVehicles(user: AuthUser): Promise<Vehicle[]> {
    const or: Prisma.VehicleWhereInput[] = [];
    if (user.roles.includes('CARRIER')) {
      const profile = await this.prisma.carrierProfile.findUnique({ where: { userId: user.id }, select: { status: true } });
      if (profile?.status === 'VERIFIED') or.push({ ownerUserId: user.id });
    }
    const companies = await this.managedVerifiedCompanies(user.id);
    if (companies.length) or.push({ companyId: { in: companies.map((c) => c.companyId) } });
    if (!or.length) return [];
    return this.prisma.vehicle.findMany({ where: { status: 'VERIFIED', OR: or }, orderBy: { createdAt: 'asc' } });
  }

  private managedVerifiedCompanies(userId: string) {
    return this.prisma.companyMember.findMany({
      where: { userId, status: 'ACTIVE', role: { in: [...MANAGER_ROLES] }, company: { status: 'VERIFIED' } },
      select: { companyId: true },
    });
  }

  private async workAreas(user: AuthUser) {
    const companies = await this.managedVerifiedCompanies(user.id);
    return this.prisma.workArea.findMany({ where: { OR: [{ carrierUserId: user.id }, { companyId: { in: companies.map((c) => c.companyId) } }] }, include: { city: true } });
  }

  private fits(vehicles: Vehicle[], r: FullRequest) {
    return vehicles
      .map((v) => ({ v, fit: cargoFit(v, r) }))
      .filter((x) => x.fit.fits)
      .map(({ v, fit }) => ({ vehicleId: v.id, plateNumber: v.plateNumber, category: v.category, loadPercent: fit.loadPercent, notes: fit.notes }));
  }

  isOpenAndCurrent(r: TransportRequest, today: string): boolean {
    const date = fromDate(r.pickupDate);
    return (OPEN_REQUEST_STATUSES as readonly string[]).includes(r.status) && !!date && addDays(date, r.flexibleDays) >= today;
  }

  /** Open requests that at least one of the carrier's vehicles can carry, soonest first. */
  async available(user: AuthUser, q: Pagination & { pickupCityId?: number; dropoffCityId?: number; serviceType?: ServiceType; myAreas?: 'true' | 'false' }) {
    const vehicles = await this.eligibleVehicles(user);
    if (!vehicles.length) return { items: [], page: q.page, pageSize: q.pageSize, total: 0, eligible: false };
    const areas = q.myAreas === 'true' ? await this.workAreas(user) : null;
    const today = moroccoToday();
    const maxPayload = Math.max(...vehicles.map((v) => v.maxWeightKg));
    const rows = await this.prisma.transportRequest.findMany({
      where: {
        status: { in: [...OPEN_REQUEST_STATUSES] },
        customerId: { not: user.id },
        pickupDate: { gte: toDate(addDays(today, -7))! },
        totalWeightKg: { lte: maxPayload },
        ...(q.pickupCityId ? { pickupCityId: q.pickupCityId } : {}),
        ...(q.dropoffCityId ? { dropoffCityId: q.dropoffCityId } : {}),
        ...(q.serviceType ? { serviceType: q.serviceType } : {}),
      },
      include: FULL_INCLUDE,
      orderBy: [{ pickupDate: 'asc' }, { publishedAt: 'asc' }],
      take: FEED_SCAN_LIMIT,
    });
    const matches = rows
      .filter((r) => this.isOpenAndCurrent(r, today) && (!areas || areas.some((a) => inWorkArea(a, { pickup: pickupPoint(r)!, serviceType: r.serviceType }))))
      .map((r) => ({ r, fits: this.fits(vehicles, r) }))
      .filter((x) => x.fits.length > 0);
    const page = matches.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    return {
      items: page.map(({ r, fits }) => ({ ...this.carrierView(r), media: undefined, mediaCount: r.media.length, fits })),
      page: q.page,
      pageSize: q.pageSize,
      total: matches.length,
      eligible: true,
    };
  }

  /** Owner and staff get the full request; an eligible carrier gets the redacted view; anyone else 404. */
  async get(user: AuthUser, id: string) {
    const r = await this.loadFull(this.prisma, id).catch(() => null);
    if (!r) throw new NotFoundException('request_not_found');
    if (r.customerId === user.id || user.roles.includes('ADMIN') || user.roles.includes('SUPPORT')) {
      return { view: 'owner' as const, ...this.ownerView(r), estimate: await this.estimateOf(r) };
    }
    if (this.isOpenAndCurrent(r, moroccoToday())) {
      const fits = this.fits(await this.eligibleVehicles(user), r);
      if (fits.length) return { view: 'carrier' as const, ...this.carrierView(r), fits, estimate: await this.pricing.latest(r.id) };
    }
    throw new NotFoundException('request_not_found');
  }

  /** Drafts get a live preview; published requests show the price stored at publish time. */
  private async estimateOf(r: FullRequest): Promise<EstimateView | null> {
    if (r.status !== 'DRAFT') return this.pricing.latest(r.id);
    if (!r.pickupCityId || !r.dropoffCityId || r.items.length === 0) return null;
    return this.pricing.estimate(priceInput(r, await this.distanceKm(this.prisma, r)));
  }

  async estimate(user: AuthUser, id: string): Promise<EstimateView | null> {
    const r = await this.loadFull(this.prisma, id).catch(() => null);
    if (!r || (r.customerId !== user.id && !user.roles.includes('ADMIN') && !user.roles.includes('SUPPORT'))) throw new NotFoundException('request_not_found');
    return this.estimateOf(r);
  }

  async adminList(p: Pagination & { status?: RequestStatus }) {
    const where: Prisma.TransportRequestWhereInput = p.status ? { status: p.status } : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.transportRequest.findMany({
        where,
        include: { pickupCity: true, dropoffCity: true, customer: { select: { id: true, fullName: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (p.page - 1) * p.pageSize,
        take: p.pageSize,
      }),
      this.prisma.transportRequest.count({ where }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        status: r.status,
        serviceType: r.serviceType,
        customer: r.customer,
        pickupCity: city(r.pickupCity),
        dropoffCity: city(r.dropoffCity),
        pickupDate: fromDate(r.pickupDate),
        totalWeightKg: r.totalWeightKg,
        createdAt: r.createdAt,
      })),
      page: p.page,
      pageSize: p.pageSize,
      total,
    };
  }
}
