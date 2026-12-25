import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Vehicle } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { MANAGER_ROLES, MembershipService } from '../companies/membership.service';

/**
 * Object-level authorisation for vehicles (anti-IDOR).
 * view:   personal owner, any ACTIVE member of the owning company, or an ADMIN.
 * manage: personal owner, or an ACTIVE OWNER/MANAGER of the owning company. Admins review, they do not edit.
 * A vehicle the user may not view answers 404, so ids cannot be probed.
 */
@Injectable()
export class VehicleAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly membership: MembershipService,
  ) {}

  async forView(user: AuthUser, vehicleId: string): Promise<Vehicle> {
    const vehicle = await this.prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!vehicle) throw new NotFoundException('vehicle_not_found');
    if (user.roles.includes('ADMIN') || vehicle.ownerUserId === user.id) return vehicle;
    if (vehicle.companyId && (await this.membership.roleIn(user.id, vehicle.companyId))) return vehicle;
    throw new NotFoundException('vehicle_not_found');
  }

  async forManage(user: AuthUser, vehicleId: string): Promise<Vehicle> {
    const vehicle = await this.prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!vehicle) throw new NotFoundException('vehicle_not_found');
    if (vehicle.ownerUserId === user.id) return vehicle;
    if (vehicle.companyId) {
      const role = await this.membership.roleIn(user.id, vehicle.companyId);
      if (role && MANAGER_ROLES.includes(role)) return vehicle;
      if (role) throw new ForbiddenException('company_manager_required');
    }
    if (user.roles.includes('ADMIN')) throw new ForbiddenException('admins_review_only');
    throw new NotFoundException('vehicle_not_found');
  }
}
