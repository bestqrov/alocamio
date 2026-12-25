import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Vehicle } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { MANAGER_ROLES } from '../companies/membership.service';
import { RequestsService } from '../requests/requests.service';

/** The carrier side of a trip, offer or booking: one carrier, or one company. */
export interface Party {
  carrierUserId: string | null;
  companyId: string | null;
}

export const partyOf = (v: Pick<Vehicle, 'ownerUserId' | 'companyId'>): Party => ({ carrierUserId: v.companyId ? null : v.ownerUserId, companyId: v.companyId });

/**
 * Answers "may this user act for that carrier party?".
 * Acting (new trip, new offer) needs an eligible vehicle: verified vehicle + verified carrier profile, or verified company
 * where the user is an active OWNER/MANAGER. Seeing and managing existing records needs only that relationship.
 */
@Injectable()
export class PartiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: RequestsService,
  ) {}

  /** Company ids the user manages (ACTIVE OWNER/MANAGER), whatever the company's verification status. */
  async managedCompanyIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.companyMember.findMany({
      where: { userId, status: 'ACTIVE', role: { in: [...MANAGER_ROLES] } },
      select: { companyId: true },
    });
    return rows.map((r) => r.companyId);
  }

  /** Prisma filter for records (trips, offers, bookings) that belong to a party the user acts for. */
  async scope(user: AuthUser): Promise<{ OR: ({ carrierUserId: string } | { companyId: { in: string[] } })[] }> {
    const companies = await this.managedCompanyIds(user.id);
    return { OR: [{ carrierUserId: user.id }, ...(companies.length ? [{ companyId: { in: companies } }] : [])] };
  }

  async actsFor(user: AuthUser, party: Party): Promise<boolean> {
    if (party.carrierUserId) return party.carrierUserId === user.id;
    if (party.companyId) return (await this.managedCompanyIds(user.id)).includes(party.companyId);
    return false;
  }

  /**
   * The vehicle the user wants to use for a trip or an offer. 404 if it is not theirs to manage,
   * 409 if it is theirs but not eligible yet (unverified vehicle, profile or company).
   */
  async eligibleVehicle(user: AuthUser, vehicleId: string): Promise<Vehicle> {
    const eligible = (await this.requests.eligibleVehicles(user)).find((v) => v.id === vehicleId);
    if (eligible) return eligible;
    const v = await this.prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { ownerUserId: true, companyId: true } });
    if (v && (await this.actsFor(user, partyOf(v)))) throw new ConflictException('vehicle_not_eligible');
    throw new NotFoundException('vehicle_not_found');
  }
}
