import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import { VEHICLE_FILLABLE_FIELDS, VEHICLE_VERIFIED_FIELDS, vehicleDocumentPlan, vehicleRuleProblems, type Pagination, type ReviewDecision, type createVehicleSchema, type updateVehicleSchema } from '@alocamio/shared';
import { Prisma, type Vehicle, type VehicleStatus } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MembershipService } from '../companies/membership.service';
import { VehicleAccessService } from './vehicle-access.service';

type CreateData = z.output<typeof createVehicleSchema>;
type UpdateData = z.output<typeof updateVehicleSchema>;

function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

@Injectable()
export class VehiclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly membership: MembershipService,
    private readonly access: VehicleAccessService,
  ) {}

  /** Personal vehicles need the CARRIER role; company vehicles need OWNER/MANAGER in that company. */
  async create(user: AuthUser, ip: string | null, data: CreateData): Promise<Vehicle> {
    const { companyId, ...fields } = data;
    if (companyId) await this.membership.requireManager(user.id, companyId);
    else if (!user.roles.includes('CARRIER')) throw new ForbiddenException('carrier_role_required');

    try {
      return await this.prisma.$transaction(async (tx) => {
        const vehicle = await tx.vehicle.create({
          data: { ...fields, ownerUserId: companyId ? null : user.id, companyId: companyId ?? null },
        });
        await this.audit.log(
          { action: 'vehicle.created', actorId: user.id, entityType: 'vehicle', entityId: vehicle.id, metadata: { companyId: companyId ?? null }, ip },
          tx,
        );
        return vehicle;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('plate_exists');
      throw e;
    }
  }

  /** Vehicles the user may see: their own plus those of companies where they are an ACTIVE member. */
  async listMine(user: AuthUser, p: Pagination, includeInactive: boolean) {
    const companyIds = (await this.membership.activeMemberships(user.id)).map((m) => m.companyId);
    const where: Prisma.VehicleWhereInput = {
      OR: [{ ownerUserId: user.id }, ...(companyIds.length ? [{ companyId: { in: companyIds } }] : [])],
      ...(includeInactive ? {} : { status: { not: 'INACTIVE' } }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vehicle.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (p.page - 1) * p.pageSize, take: p.pageSize }),
      this.prisma.vehicle.count({ where }),
    ]);
    return { items, page: p.page, pageSize: p.pageSize, total };
  }

  get(user: AuthUser, id: string): Promise<Vehicle> {
    return this.access.forView(user, id);
  }

  /** Editing a verified vehicle's identity or capacity sends it back to review; completing a missing size or body does not. */
  async update(user: AuthUser, ip: string | null, id: string, data: UpdateData): Promise<Vehicle> {
    const current = await this.access.forManage(user, id);
    if (current.status === 'INACTIVE') throw new ConflictException('vehicle_inactive');

    // Cross-field rules must hold for the merged result, not only for the patch.
    const merged = { ...current, ...data };
    const hasTemp = merged.minTempC != null || merged.maxTempC != null;
    if (hasTemp && !merged.refrigerated) throw new BadRequestException('temperature_requires_refrigeration');
    if (merged.minTempC != null && merged.maxTempC != null && merged.minTempC > merged.maxTempC) {
      throw new BadRequestException('temperature_range_invalid');
    }
    if (merged.category === 'REFRIGERATED_TRUCK' && !merged.refrigerated) {
      throw new BadRequestException('refrigerated_category_requires_refrigeration');
    }

    const [problem] = vehicleRuleProblems(merged);
    if (problem) throw new BadRequestException(problem.message);

    const changed = (Object.keys(data) as (keyof UpdateData)[]).filter(
      (k) => data[k] !== undefined && (data[k] ?? null) !== ((current as Record<string, unknown>)[k] ?? null),
    );
    const completed = (k: string) => (VEHICLE_FILLABLE_FIELDS as readonly string[]).includes(k) && (current as Record<string, unknown>)[k] == null;
    const needsReview = current.status === 'VERIFIED' && changed.some((k) => (VEHICLE_VERIFIED_FIELDS as readonly string[]).includes(k) && !completed(k));

    try {
      return await this.prisma.$transaction(async (tx) => {
        const vehicle = await tx.vehicle.update({
          where: { id },
          data: { ...data, ...(needsReview ? { status: 'PENDING_VERIFICATION', verifiedAt: null, verifiedById: null } : {}) },
        });
        await this.audit.log(
          { action: 'vehicle.updated', actorId: user.id, entityType: 'vehicle', entityId: id, metadata: { fields: changed, reverify: needsReview }, ip },
          tx,
        );
        return vehicle;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('plate_exists');
      throw e;
    }
  }

  /** Vehicles are retired, never deleted, so future bookings keep their history. */
  async deactivate(user: AuthUser, ip: string | null, id: string): Promise<Vehicle> {
    await this.access.forManage(user, id);
    return this.prisma.$transaction(async (tx) => {
      const vehicle = await tx.vehicle.update({ where: { id }, data: { status: 'INACTIVE', assignedDriverId: null } });
      await this.audit.log({ action: 'vehicle.deactivated', actorId: user.id, entityType: 'vehicle', entityId: id, ip }, tx);
      return vehicle;
    });
  }

  /** Only company vehicles have drivers; the driver must be an ACTIVE DRIVER of the same company. */
  async assignDriver(user: AuthUser, ip: string | null, id: string, driverUserId: string | null): Promise<Vehicle> {
    const vehicle = await this.access.forManage(user, id);
    if (!vehicle.companyId) throw new BadRequestException('personal_vehicle_has_no_driver');
    if (vehicle.status === 'INACTIVE') throw new ConflictException('vehicle_inactive');
    if (driverUserId) {
      const role = await this.membership.roleIn(driverUserId, vehicle.companyId);
      if (role !== 'DRIVER') throw new BadRequestException('driver_not_in_company');
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.vehicle.update({ where: { id }, data: { assignedDriverId: driverUserId } });
      await this.audit.log(
        { action: 'vehicle.driver.assigned', actorId: user.id, entityType: 'vehicle', entityId: id, metadata: { driverUserId }, ip },
        tx,
      );
      return updated;
    });
  }

  // ---------- admin ----------

  async list(p: Pagination, status?: VehicleStatus) {
    const where = status ? { status } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vehicle.findMany({
        where,
        include: { documents: { select: { id: true, type: true, status: true, expiresOn: true } } },
        orderBy: { createdAt: 'asc' },
        skip: (p.page - 1) * p.pageSize,
        take: p.pageSize,
      }),
      this.prisma.vehicle.count({ where }),
    ]);
    return { items, page: p.page, pageSize: p.pageSize, total };
  }

  /** A vehicle can only be verified once its carte grise (and its trailer's, if it has one) has been approved. */
  async review(adminId: string, ip: string | null, id: string, decision: ReviewDecision): Promise<Vehicle> {
    return this.prisma.$transaction(async (tx) => {
      const vehicle = await tx.vehicle.findUnique({ where: { id } });
      if (!vehicle) throw new NotFoundException('vehicle_not_found');
      if (vehicle.status === 'INACTIVE') throw new ConflictException('vehicle_inactive');
      if (decision.decision === 'approve') {
        const approved = new Set((await tx.vehicleDocument.findMany({ where: { vehicleId: id, status: 'APPROVED' }, select: { type: true } })).map((d) => d.type));
        const missing = vehicleDocumentPlan(vehicle).find((d) => d.need === 'required' && !approved.has(d.type));
        if (missing) throw new ConflictException(missing.type === 'CARTE_GRISE' ? 'carte_grise_required' : 'trailer_carte_grise_required');
      }
      const updated = await tx.vehicle.update({
        where: { id },
        data:
          decision.decision === 'approve'
            ? { status: 'VERIFIED', verifiedAt: new Date(), verifiedById: adminId, rejectionReason: null }
            : { status: 'REJECTED', verifiedAt: null, verifiedById: adminId, rejectionReason: decision.reason },
      });
      await this.audit.log({ action: 'admin.vehicle.reviewed', actorId: adminId, entityType: 'vehicle', entityId: id, metadata: decision, ip }, tx);
      return updated;
    });
  }
}
