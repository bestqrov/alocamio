import { Injectable, NotFoundException } from '@nestjs/common';
import type { Pagination } from '@alocamio/shared';
import type { City, Prisma } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { PartiesService } from './parties.service';
import { isoDate } from './trips.service';

const INCLUDE = {
  request: { include: { pickupCity: true, dropoffCity: true, items: { orderBy: { position: 'asc' } } } },
  vehicle: true,
  customer: { select: { id: true, fullName: true, phone: true } },
  carrier: { select: { id: true, fullName: true, phone: true, carrierProfile: { select: { displayName: true, whatsappPhone: true, status: true } } } },
  company: { select: { id: true, legalName: true, tradeName: true, phone: true, status: true } },
  offer: { select: { includesLoading: true, includesUnloading: true, includesTolls: true, extraServices: true, notes: true } },
} as const satisfies Prisma.BookingInclude;
type FullBooking = Prisma.BookingGetPayload<{ include: typeof INCLUDE }>;

const city = (c: City | null) => (c ? { id: c.id, slug: c.slug, nameAr: c.nameAr, nameFr: c.nameFr } : null);

/**
 * A booking is the moment both sides have agreed, so each now sees the other's contact details (spec §9: phones are
 * not shown before the appropriate stage). Nobody else can open it.
 */
@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parties: PartiesService,
  ) {}

  private view(b: FullBooking, as: 'customer' | 'carrier' | 'staff') {
    const r = b.request;
    const carrier = b.company
      ? { kind: 'company' as const, name: b.company.tradeName ?? b.company.legalName, phone: b.company.phone, verified: b.company.status === 'VERIFIED' }
      : {
          kind: 'carrier' as const,
          name: b.carrier?.carrierProfile?.displayName ?? b.carrier?.fullName ?? '—',
          phone: b.carrier?.carrierProfile?.whatsappPhone ?? b.carrier?.phone ?? null,
          verified: b.carrier?.carrierProfile?.status === 'VERIFIED',
        };
    return {
      id: b.id,
      as,
      agreedPriceCentimes: b.agreedPriceCentimes,
      currency: b.currency,
      paymentStatus: b.paymentStatus,
      reservedKg: b.reservedKg,
      createdAt: b.createdAt,
      offer: b.offer,
      request: {
        id: r.id,
        status: r.status,
        pickupCity: city(r.pickupCity),
        pickupAddress: r.pickupAddress,
        pickupLat: r.pickupLat,
        pickupLng: r.pickupLng,
        dropoffCity: city(r.dropoffCity),
        dropoffAddress: r.dropoffAddress,
        dropoffLat: r.dropoffLat,
        dropoffLng: r.dropoffLng,
        pickupDate: r.pickupDate ? isoDate(r.pickupDate) : null,
        pickupTimeFrom: r.pickupTimeFrom,
        pickupTimeTo: r.pickupTimeTo,
        flexibleDays: r.flexibleDays,
        needsLoading: r.needsLoading,
        needsUnloading: r.needsUnloading,
        loadingBy: r.loadingBy,
        notes: r.notes,
        totalWeightKg: r.totalWeightKg,
        distanceKm: r.distanceKm,
        items: r.items.map(({ id: _i, requestId: _r, ...i }) => i),
      },
      vehicle: { id: b.vehicle.id, category: b.vehicle.category, plateNumber: b.vehicle.plateNumber, make: b.vehicle.make, model: b.vehicle.model, refrigerated: b.vehicle.refrigerated },
      carrier,
      customer: { name: b.customer.fullName, phone: b.customer.phone },
    };
  }

  private async role(user: AuthUser, b: Pick<FullBooking, 'customerId' | 'carrierUserId' | 'companyId'>): Promise<'customer' | 'carrier' | 'staff' | null> {
    if (b.customerId === user.id) return 'customer';
    if (await this.parties.actsFor(user, b)) return 'carrier';
    if (user.roles.includes('ADMIN') || user.roles.includes('SUPPORT')) return 'staff';
    return null;
  }

  async get(user: AuthUser, id: string) {
    const b = await this.prisma.booking.findUnique({ where: { id }, include: INCLUDE });
    const as = b ? await this.role(user, b) : null;
    if (!b || !as) throw new NotFoundException('booking_not_found');
    return this.view(b, as);
  }

  async forRequest(user: AuthUser, requestId: string) {
    const b = await this.prisma.booking.findUnique({ where: { requestId }, include: INCLUDE });
    const as = b ? await this.role(user, b) : null;
    if (!b || !as) throw new NotFoundException('booking_not_found');
    return this.view(b, as);
  }

  async mine(user: AuthUser, p: Pagination) {
    const where: Prisma.BookingWhereInput = { OR: [{ customerId: user.id }, ...(await this.parties.scope(user)).OR] };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.booking.findMany({ where, include: INCLUDE, orderBy: { createdAt: 'desc' }, skip: (p.page - 1) * p.pageSize, take: p.pageSize }),
      this.prisma.booking.count({ where }),
    ]);
    const items = await Promise.all(
      rows.map(async (b) => {
        const v = this.view(b, (await this.role(user, b)) ?? 'customer');
        return {
          id: v.id,
          as: v.as,
          agreedPriceCentimes: v.agreedPriceCentimes,
          currency: v.currency,
          status: v.request.status,
          pickupCity: v.request.pickupCity,
          dropoffCity: v.request.dropoffCity,
          pickupDate: v.request.pickupDate,
          counterpart: v.as === 'customer' ? v.carrier.name : v.customer.name,
          createdAt: v.createdAt,
        };
      }),
    );
    return { items, page: p.page, pageSize: p.pageSize, total };
  }
}
