import { Injectable, NotFoundException } from '@nestjs/common';
import type { Pagination } from '@alocamio/shared';
import type { City, Prisma } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { movingView } from '../requests/requests.service';
import { PartiesService } from './parties.service';
import { isoDate } from './trips.service';

const INCLUDE = {
  request: {
    include: {
      pickupCity: true,
      dropoffCity: true,
      items: { orderBy: { position: 'asc' } },
      moving: true,
      events: { orderBy: { createdAt: 'asc' }, select: { fromStatus: true, toStatus: true, reason: true, createdAt: true, actorId: true } },
    },
  },
  reviews: { select: { authorSide: true, rating: true, comment: true, createdAt: true } },
  disputes: { orderBy: { createdAt: 'desc' }, select: { id: true, status: true, reason: true, outcome: true, openedBySide: true, createdAt: true } },
  vehicle: true,
  customer: { select: { id: true, fullName: true, phone: true } },
  carrier: { select: { id: true, fullName: true, phone: true, carrierProfile: { select: { displayName: true, whatsappPhone: true, status: true } } } },
  company: { select: { id: true, legalName: true, tradeName: true, phone: true, status: true } },
  offer: { select: { includesLoading: true, includesUnloading: true, includesTolls: true, extraServices: true, notes: true } },
} as const satisfies Prisma.BookingInclude;
type FullBooking = Prisma.BookingGetPayload<{ include: typeof INCLUDE }>;

export type BookingAs = 'customer' | 'carrier' | 'driver' | 'staff';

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

  private view(b: FullBooking, as: BookingAs) {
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
      offerId: b.offerId,
      as,
      agreedPriceCentimes: b.agreedPriceCentimes,
      currency: b.currency,
      paymentStatus: b.paymentStatus,
      paymentMethod: b.paymentMethod,
      paymentReportedAt: b.paymentReportedAt,
      reservedKg: b.reservedKg,
      createdAt: b.createdAt,
      pickupStartedAt: b.pickupStartedAt,
      pickedUpAt: b.pickedUpAt,
      deliveredAt: b.deliveredAt,
      deliveryNote: b.deliveryNote,
      completedAt: b.completedAt,
      cancelledAt: b.cancelledAt,
      cancelReason: b.cancelReason,
      cancelledBy: !b.cancelledAt ? null : b.cancelledById === b.customerId ? ('customer' as const) : b.request.status === 'CANCELLED' && b.disputes.some((d) => d.outcome === 'CANCELLED') ? ('platform' as const) : ('carrier' as const),
      /** Status history; who acted is reduced to "this side / the other side / platform". */
      timeline: b.request.events.map((e) => ({
        from: e.fromStatus,
        to: e.toStatus,
        reason: e.reason,
        at: e.createdAt,
        by: e.fromStatus === 'DISPUTED' || !e.actorId ? ('platform' as const) : e.actorId === b.customerId ? ('customer' as const) : ('carrier' as const),
      })),
      reviews: {
        byCustomer: b.reviews.find((x) => x.authorSide === 'CUSTOMER') ?? null,
        byCarrier: b.reviews.find((x) => x.authorSide === 'CARRIER') ?? null,
      },
      disputes: b.disputes,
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
        moving: movingView(r.moving),
      },
      vehicle: { id: b.vehicle.id, category: b.vehicle.category, plateNumber: b.vehicle.plateNumber, make: b.vehicle.make, model: b.vehicle.model, refrigerated: b.vehicle.refrigerated },
      carrier,
      customer: { name: b.customer.fullName, phone: b.customer.phone },
    };
  }

  private async role(user: AuthUser, b: Pick<FullBooking, 'customerId' | 'carrierUserId' | 'companyId' | 'vehicle'>): Promise<BookingAs | null> {
    if (b.customerId === user.id) return 'customer';
    if (await this.parties.actsFor(user, b)) return 'carrier';
    // A company driver assigned to the vehicle runs the transport, so needs the addresses and contacts.
    if (b.companyId && b.vehicle.assignedDriverId === user.id) return 'driver';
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
    const where: Prisma.BookingWhereInput = {
      OR: [{ customerId: user.id }, ...(await this.parties.scope(user)).OR, { companyId: { not: null }, vehicle: { assignedDriverId: user.id } }],
    };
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
