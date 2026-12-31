import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import { MAX_WORK_AREAS, MAX_WORK_AREA_KM, cargoFit, geoKm, inWorkArea, type createWorkAreaSchema, type updateWorkAreaSchema } from '@alocamio/shared';
import { Prisma } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestsService, pickupPoint, type FullRequest } from '../requests/requests.service';
import { PartiesService, type Party } from './parties.service';
import { cityView } from './trips.service';

const INCLUDE = { city: true, company: { select: { id: true, legalName: true, tradeName: true } } } as const satisfies Prisma.WorkAreaInclude;
type FullArea = Prisma.WorkAreaGetPayload<{ include: typeof INCLUDE }>;

const view = (a: FullArea) => ({
  id: a.id,
  company: a.company && { id: a.company.id, name: a.company.tradeName ?? a.company.legalName },
  city: cityView(a.city),
  radiusKm: a.radiusKm,
  intercity: a.intercity,
  alerts: a.alerts,
});

/**
 * The places where a carrier works every day, for who does not announce trips: a motorcycle, a triporteur, a city van.
 * Only a city and a distance are kept, never the carrier's position. Customers do not see them.
 */
@Injectable()
export class WorkAreasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly parties: PartiesService,
    private readonly requests: RequestsService,
  ) {}

  async mine(user: AuthUser) {
    const rows = await this.prisma.workArea.findMany({ where: await this.parties.scope(user), include: INCLUDE, orderBy: { createdAt: 'asc' } });
    return { items: rows.map(view) };
  }

  async create(user: AuthUser, ip: string | null, d: z.output<typeof createWorkAreaSchema>) {
    const party: Party = d.companyId ? { carrierUserId: null, companyId: d.companyId } : { carrierUserId: user.id, companyId: null };
    if (d.companyId ? !(await this.parties.actsFor(user, party)) : !user.roles.includes('CARRIER')) throw new ForbiddenException(d.companyId ? 'forbidden' : 'carrier_role_required');
    if (!(await this.requests.cities()).some((c) => c.id === d.cityId)) throw new BadRequestException('unknown_city');
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Two taps at the same time must not pass the limit.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`work_areas:${d.companyId ?? user.id}`}, 0))`;
        if ((await tx.workArea.count({ where: party })) >= MAX_WORK_AREAS) throw new ConflictException('too_many_work_areas');
        const a = await tx.workArea.create({ data: { ...party, cityId: d.cityId, radiusKm: d.radiusKm, intercity: d.intercity }, include: INCLUDE });
        await this.audit.log({ action: 'work_area.created', actorId: user.id, entityType: 'work_area', entityId: a.id, ip }, tx);
        return view(a);
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('work_area_exists');
      throw e;
    }
  }

  private async own(user: AuthUser, id: string): Promise<void> {
    if (!(await this.prisma.workArea.findFirst({ where: { id, ...(await this.parties.scope(user)) }, select: { id: true } }))) throw new NotFoundException('work_area_not_found');
  }

  async update(user: AuthUser, ip: string | null, id: string, d: z.output<typeof updateWorkAreaSchema>) {
    await this.own(user, id);
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.workArea.update({ where: { id }, data: d, include: INCLUDE });
      await this.audit.log({ action: 'work_area.updated', actorId: user.id, entityType: 'work_area', entityId: id, metadata: { fields: Object.keys(d) }, ip }, tx);
      return view(a);
    });
  }

  async remove(user: AuthUser, ip: string | null, id: string): Promise<void> {
    await this.own(user, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.workArea.deleteMany({ where: { id } });
      await this.audit.log({ action: 'work_area.deleted', actorId: user.id, entityType: 'work_area', entityId: id, ip }, tx);
    });
  }

  /** The carriers working around a request's pickup, with alerts on and a verified vehicle that can take it. */
  async partiesFor(r: FullRequest): Promise<Party[]> {
    const pickup = pickupPoint(r);
    if (!pickup) return [];
    const near = (await this.requests.cities()).filter((c) => geoKm(c, pickup) <= MAX_WORK_AREA_KM);
    const areas = await this.prisma.workArea.findMany({
      where: {
        alerts: true,
        cityId: { in: near.map((c) => c.id) },
        OR: [{ company: { status: 'VERIFIED' } }, { carrierUserId: { not: r.customerId }, carrier: { status: 'ACTIVE', carrierProfile: { status: 'VERIFIED' } } }],
      },
      include: { city: true },
    });
    const parties = new Map<string, Party>();
    for (const a of areas) if (inWorkArea(a, { pickup, serviceType: r.serviceType })) parties.set(a.companyId ?? a.carrierUserId!, { carrierUserId: a.carrierUserId, companyId: a.companyId });
    if (!parties.size) return [];
    const list = [...parties.values()];
    const vehicles = await this.prisma.vehicle.findMany({
      where: {
        status: 'VERIFIED',
        maxWeightKg: { gte: r.totalWeightKg },
        OR: [{ companyId: { in: list.flatMap((p) => p.companyId ?? []) } }, { companyId: null, ownerUserId: { in: list.flatMap((p) => p.carrierUserId ?? []) } }],
      },
    });
    const able = new Set(vehicles.filter((v) => cargoFit(v, r).fits).map((v) => v.companyId ?? v.ownerUserId));
    return list.filter((p) => able.has(p.companyId ?? p.carrierUserId));
  }
}
