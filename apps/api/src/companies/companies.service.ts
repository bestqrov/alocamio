import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { parseIdentifier, type Pagination, type ReviewDecision } from '@alocamio/shared';
import { Prisma, type CompanyMemberRole, type VerificationStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MembershipService } from './membership.service';

interface Actor {
  id: string;
  ip: string | null;
}

/** Only the minimum about other members: no email, no phone. */
const memberSelect = {
  id: true,
  role: true,
  status: true,
  createdAt: true,
  user: { select: { id: true, fullName: true } },
} satisfies Prisma.CompanyMemberSelect;

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly membership: MembershipService,
  ) {}

  /** Creates the company with the creator as OWNER and grants them the COMPANY role. */
  async create(actor: Actor, data: { legalName: string; tradeName?: string | null; ice?: string; city: string; phone: string }) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const company = await tx.company.create({
          data: {
            legalName: data.legalName,
            tradeName: data.tradeName ?? null,
            ice: data.ice ?? null,
            city: data.city,
            phone: data.phone,
            createdById: actor.id,
            members: { create: { userId: actor.id, role: 'OWNER', status: 'ACTIVE' } },
          },
        });
        await tx.userRole.createMany({ data: [{ userId: actor.id, role: 'COMPANY' }], skipDuplicates: true });
        await this.audit.log({ action: 'company.created', actorId: actor.id, entityType: 'company', entityId: company.id, ip: actor.ip }, tx);
        return company;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('ice_exists');
      throw e;
    }
  }

  /** Companies the user belongs to (ACTIVE), with their role. */
  async mine(userId: string) {
    const rows = await this.prisma.companyMember.findMany({
      where: { userId, status: 'ACTIVE' },
      include: { company: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ ...r.company, myRole: r.role }));
  }

  async get(userId: string, companyId: string) {
    const role = await this.membership.requireMember(userId, companyId);
    const company = await this.prisma.company.findUniqueOrThrow({ where: { id: companyId } });
    return { ...company, myRole: role };
  }

  async update(actor: Actor, companyId: string, data: { tradeName?: string | null; city?: string; phone?: string }) {
    await this.membership.requireManager(actor.id, companyId);
    return this.prisma.$transaction(async (tx) => {
      const company = await tx.company.update({ where: { id: companyId }, data });
      await this.audit.log(
        { action: 'company.updated', actorId: actor.id, entityType: 'company', entityId: companyId, metadata: { fields: Object.keys(data) }, ip: actor.ip },
        tx,
      );
      return company;
    });
  }

  async members(userId: string, companyId: string) {
    await this.membership.requireMember(userId, companyId);
    return this.prisma.companyMember.findMany({
      where: { companyId, status: { in: ['ACTIVE', 'INVITED'] } },
      select: memberSelect,
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Invites an existing account. The person must accept before they see anything of the company. */
  async invite(actor: Actor, companyId: string, identifier: string, role: Exclude<CompanyMemberRole, 'OWNER'>) {
    const myRole = await this.membership.requireManager(actor.id, companyId);
    if (myRole === 'MANAGER' && role === 'MANAGER') throw new ForbiddenException('only_owner_invites_managers');

    const id = parseIdentifier(identifier);
    if (!id) throw new BadRequestException('invalid_identifier');
    const user = await this.prisma.user.findUnique({ where: id.kind === 'phone' ? { phone: id.value } : { email: id.value }, select: { id: true, status: true } });
    if (!user || user.status !== 'ACTIVE') throw new NotFoundException('user_not_found');

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.companyMember.findUnique({ where: { companyId_userId: { companyId, userId: user.id } } });
      if (existing && (existing.status === 'ACTIVE' || existing.status === 'INVITED')) throw new ConflictException('already_member');
      const member = existing
        ? await tx.companyMember.update({ where: { id: existing.id }, data: { role, status: 'INVITED', invitedById: actor.id }, select: memberSelect })
        : await tx.companyMember.create({ data: { companyId, userId: user.id, role, status: 'INVITED', invitedById: actor.id }, select: memberSelect });
      await this.audit.log(
        { action: 'company.member.invited', actorId: actor.id, entityType: 'company', entityId: companyId, metadata: { userId: user.id, role }, ip: actor.ip },
        tx,
      );
      return member;
    });
  }

  /**
   * Removes a member. Owners remove managers and drivers; managers remove drivers; anyone but an owner may leave.
   * Removed drivers are unassigned from the company's vehicles in the same transaction.
   */
  async removeMember(actor: Actor, companyId: string, memberId: string) {
    const myRole = await this.membership.requireMember(actor.id, companyId);
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.companyMember.findFirst({ where: { id: memberId, companyId, status: { in: ['ACTIVE', 'INVITED'] } } });
      if (!target) throw new NotFoundException('member_not_found');
      const self = target.userId === actor.id;
      if (target.role === 'OWNER') throw new ForbiddenException('owner_cannot_be_removed');
      const allowed = self || myRole === 'OWNER' || (myRole === 'MANAGER' && target.role === 'DRIVER');
      if (!allowed) throw new ForbiddenException('company_manager_required');

      await tx.companyMember.update({ where: { id: target.id }, data: { status: 'REMOVED' } });
      await tx.vehicle.updateMany({ where: { companyId, assignedDriverId: target.userId }, data: { assignedDriverId: null } });
      await this.audit.log(
        { action: 'company.member.removed', actorId: actor.id, entityType: 'company', entityId: companyId, metadata: { userId: target.userId, self }, ip: actor.ip },
        tx,
      );
    });
  }

  /** Pending invitations addressed to the user. */
  async invitations(userId: string) {
    return this.prisma.companyMember.findMany({
      where: { userId, status: 'INVITED' },
      select: { id: true, role: true, createdAt: true, company: { select: { id: true, legalName: true, tradeName: true, city: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async respond(actor: Actor, membershipId: string, accept: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const invite = await tx.companyMember.findFirst({ where: { id: membershipId, userId: actor.id, status: 'INVITED' } });
      if (!invite) throw new NotFoundException('invitation_not_found');
      await tx.companyMember.update({ where: { id: invite.id }, data: { status: accept ? 'ACTIVE' : 'DECLINED' } });
      await this.audit.log(
        {
          action: accept ? 'company.member.accepted' : 'company.member.declined',
          actorId: actor.id,
          entityType: 'company',
          entityId: invite.companyId,
          ip: actor.ip,
        },
        tx,
      );
      return { companyId: invite.companyId, status: accept ? 'ACTIVE' : 'DECLINED' };
    });
  }

  // ---------- admin ----------

  async list(p: Pagination, status?: VerificationStatus) {
    const where = status ? { status } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.company.findMany({ where, orderBy: { createdAt: 'asc' }, skip: (p.page - 1) * p.pageSize, take: p.pageSize }),
      this.prisma.company.count({ where }),
    ]);
    return { items, page: p.page, pageSize: p.pageSize, total };
  }

  async review(admin: Actor, companyId: string, decision: ReviewDecision) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.company.findUnique({ where: { id: companyId }, select: { id: true } }))) throw new NotFoundException('company_not_found');
      if (decision.decision === 'approve') {
        const register = await tx.accountDocument.count({ where: { companyId, type: 'COMMERCIAL_REGISTER', status: 'APPROVED' } });
        if (register === 0) throw new ConflictException('commercial_register_required');
      }
      const company = await tx.company.update({
        where: { id: companyId },
        data:
          decision.decision === 'approve'
            ? { status: 'VERIFIED', verifiedAt: new Date(), verifiedById: admin.id, rejectionReason: null }
            : { status: 'REJECTED', verifiedAt: null, verifiedById: admin.id, rejectionReason: decision.reason },
      });
      await this.audit.log({ action: 'admin.company.reviewed', actorId: admin.id, entityType: 'company', entityId: companyId, metadata: decision, ip: admin.ip }, tx);
      return company;
    });
  }
}
