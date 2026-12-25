import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CarrierProfileInput, Pagination, ReviewDecision } from '@alocamio/shared';
import type { VerificationStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

type ProfileData = { displayName?: string | null; baseCity: string; bio?: string | null; whatsappPhone?: string | null };

@Injectable()
export class CarriersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async mine(userId: string) {
    const profile = await this.prisma.carrierProfile.findUnique({ where: { userId } });
    if (!profile) throw new NotFoundException('carrier_profile_not_found');
    return profile;
  }

  /** Creates or updates the profile. Editing descriptive fields keeps an existing verification. */
  async save(userId: string, data: ProfileData & Partial<CarrierProfileInput>, ip: string | null) {
    const fields = {
      displayName: data.displayName ?? null,
      baseCity: data.baseCity,
      bio: data.bio ?? null,
      whatsappPhone: data.whatsappPhone ?? null,
    };
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.carrierProfile.upsert({ where: { userId }, create: { userId, ...fields }, update: fields });
      await this.audit.log({ action: 'carrier.profile.saved', actorId: userId, entityType: 'carrier_profile', entityId: userId, ip }, tx);
      return profile;
    });
  }

  async list(p: Pagination, status?: VerificationStatus) {
    const where = status ? { status } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.carrierProfile.findMany({
        where,
        include: { user: { select: { fullName: true, phone: true, email: true, status: true } } },
        orderBy: { createdAt: 'asc' },
        skip: (p.page - 1) * p.pageSize,
        take: p.pageSize,
      }),
      this.prisma.carrierProfile.count({ where }),
    ]);
    return { items, page: p.page, pageSize: p.pageSize, total };
  }

  async review(adminId: string, userId: string, decision: ReviewDecision, ip: string | null) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.carrierProfile.findUnique({ where: { userId }, select: { userId: true } }))) {
        throw new NotFoundException('carrier_profile_not_found');
      }
      if (decision.decision === 'approve') {
        const license = await tx.accountDocument.count({ where: { userId, type: 'DRIVING_LICENSE', status: 'APPROVED' } });
        if (license === 0) throw new ConflictException('driving_license_required');
      }
      const profile = await tx.carrierProfile.update({
        where: { userId },
        data:
          decision.decision === 'approve'
            ? { status: 'VERIFIED', verifiedAt: new Date(), verifiedById: adminId, rejectionReason: null }
            : { status: 'REJECTED', verifiedAt: null, verifiedById: adminId, rejectionReason: decision.reason },
      });
      await this.audit.log(
        { action: 'admin.carrier.reviewed', actorId: adminId, entityType: 'carrier_profile', entityId: userId, metadata: decision, ip },
        tx,
      );
      return profile;
    });
  }
}
