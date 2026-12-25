import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { CompanyMemberRole } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const MANAGER_ROLES: readonly CompanyMemberRole[] = ['OWNER', 'MANAGER'];

/** Answers "what may this user do in this company?". Every company-scoped check goes through here. */
@Injectable()
export class MembershipService {
  constructor(private readonly prisma: PrismaService) {}

  /** The user's ACTIVE role in the company, or null. */
  async roleIn(userId: string, companyId: string): Promise<CompanyMemberRole | null> {
    const m = await this.prisma.companyMember.findUnique({
      where: { companyId_userId: { companyId, userId } },
      select: { role: true, status: true },
    });
    return m?.status === 'ACTIVE' ? m.role : null;
  }

  /** 404 (not 403) for non-members, so company ids cannot be probed. */
  async requireMember(userId: string, companyId: string): Promise<CompanyMemberRole> {
    const role = await this.roleIn(userId, companyId);
    if (!role) throw new NotFoundException('company_not_found');
    return role;
  }

  async requireManager(userId: string, companyId: string): Promise<CompanyMemberRole> {
    const role = await this.requireMember(userId, companyId);
    if (!MANAGER_ROLES.includes(role)) throw new ForbiddenException('company_manager_required');
    return role;
  }

  /** Company ids where the user is an ACTIVE member, with their role. */
  async activeMemberships(userId: string): Promise<{ companyId: string; role: CompanyMemberRole }[]> {
    return this.prisma.companyMember.findMany({ where: { userId, status: 'ACTIVE' }, select: { companyId: true, role: true } });
  }
}
