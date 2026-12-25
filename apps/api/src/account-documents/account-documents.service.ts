import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Pagination, ReviewDecision } from '@alocamio/shared';
import type { AccountDocument, AccountDocumentType, DocumentStatus, Prisma } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { DocumentUploadService, type UploadedFile } from '../storage/upload.service';
import { MembershipService } from '../companies/membership.service';

/** Whose document: a carrier (themselves) or a company (managed by its OWNER/MANAGER). */
export type DocumentOwner = { kind: 'carrier'; userId: string } | { kind: 'company'; companyId: string };

export function publicAccountDocument(d: AccountDocument) {
  return {
    id: d.id,
    type: d.type,
    mimeType: d.mimeType,
    sizeBytes: d.sizeBytes,
    expiresOn: d.expiresOn ? d.expiresOn.toISOString().slice(0, 10) : null,
    status: d.status,
    rejectionReason: d.rejectionReason,
    createdAt: d.createdAt,
  };
}

const FILE_NAMES: Record<AccountDocumentType, string> = {
  DRIVING_LICENSE: 'permis',
  PROFESSIONAL_CARD: 'carte-professionnelle',
  COMMERCIAL_REGISTER: 'registre-commerce',
  ICE_CERTIFICATE: 'attestation-ice',
  TRANSPORT_LICENSE: 'agrement-transport',
  OTHER: 'document',
};

@Injectable()
export class AccountDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly uploads: DocumentUploadService,
    private readonly membership: MembershipService,
  ) {}

  /** Carriers manage their own; companies need OWNER/MANAGER (drivers cannot see company papers). */
  private async authorize(user: AuthUser, owner: DocumentOwner): Promise<Prisma.AccountDocumentWhereInput> {
    if (owner.kind === 'carrier') {
      if (owner.userId !== user.id) throw new NotFoundException('document_not_found');
      if (!user.roles.includes('CARRIER')) throw new ForbiddenException('carrier_role_required');
      return { userId: owner.userId };
    }
    await this.membership.requireManager(user.id, owner.companyId);
    return { companyId: owner.companyId };
  }

  async upload(user: AuthUser, ip: string | null, owner: DocumentOwner, meta: { type: AccountDocumentType; expiresOn?: string }, file?: UploadedFile) {
    const scope = await this.authorize(user, owner);
    const stored = await this.uploads.store('account-docs', file);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const doc = await tx.accountDocument.create({
          data: {
            userId: (scope.userId as string | undefined) ?? null,
            companyId: (scope.companyId as string | undefined) ?? null,
            type: meta.type,
            storageKey: stored.key,
            mimeType: stored.mime,
            sizeBytes: stored.size,
            sha256: stored.sha256,
            expiresOn: meta.expiresOn ? new Date(`${meta.expiresOn}T00:00:00Z`) : null,
            uploadedById: user.id,
          },
        });
        await this.audit.log(
          { action: 'account.document.uploaded', actorId: user.id, entityType: 'account_document', entityId: doc.id, metadata: { owner, type: meta.type }, ip },
          tx,
        );
        return publicAccountDocument(doc);
      });
    } catch (e) {
      await this.uploads.discard(stored.key);
      throw e;
    }
  }

  async list(user: AuthUser, owner: DocumentOwner) {
    const scope = await this.authorize(user, owner);
    const docs = await this.prisma.accountDocument.findMany({ where: scope, orderBy: { createdAt: 'desc' } });
    return docs.map(publicAccountDocument);
  }

  async signedUrl(user: AuthUser, ip: string | null, owner: DocumentOwner | null, id: string) {
    // owner === null: admin access (route is ADMIN-only).
    const scope = owner ? await this.authorize(user, owner) : {};
    const doc = await this.prisma.accountDocument.findFirst({ where: { id, ...scope } });
    if (!doc) throw new NotFoundException('document_not_found');
    const ext = doc.storageKey.split('.').pop();
    const { token, expiresAt } = this.storage.sign({ key: doc.storageKey, mime: doc.mimeType, filename: `${FILE_NAMES[doc.type]}.${ext}` });
    await this.audit.log({ action: 'account.document.accessed', actorId: user.id, entityType: 'account_document', entityId: doc.id, metadata: { asAdmin: owner === null }, ip });
    return { url: `/api/v1/files/${token}`, expiresAt };
  }

  async remove(user: AuthUser, ip: string | null, owner: DocumentOwner, id: string) {
    const scope = await this.authorize(user, owner);
    const doc = await this.prisma.accountDocument.findFirst({ where: { id, ...scope } });
    if (!doc) throw new NotFoundException('document_not_found');
    if (doc.status === 'APPROVED') throw new ConflictException('approved_document_is_kept');
    await this.prisma.$transaction(async (tx) => {
      await tx.accountDocument.delete({ where: { id } });
      await this.audit.log({ action: 'account.document.deleted', actorId: user.id, entityType: 'account_document', entityId: id, metadata: { owner, type: doc.type }, ip }, tx);
    });
    await this.storage.delete(doc.storageKey);
  }

  // ---------- admin ----------

  async adminList(p: Pagination, status?: DocumentStatus) {
    const where = status ? { status } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.accountDocument.findMany({ where, orderBy: { createdAt: 'asc' }, skip: (p.page - 1) * p.pageSize, take: p.pageSize }),
      this.prisma.accountDocument.count({ where }),
    ]);
    return { items: items.map((d) => ({ ...publicAccountDocument(d), userId: d.userId, companyId: d.companyId })), page: p.page, pageSize: p.pageSize, total };
  }

  async review(adminId: string, ip: string | null, id: string, decision: ReviewDecision) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.accountDocument.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('document_not_found');
      const doc = await tx.accountDocument.update({
        where: { id },
        data:
          decision.decision === 'approve'
            ? { status: 'APPROVED', reviewedAt: new Date(), reviewedById: adminId, rejectionReason: null }
            : { status: 'REJECTED', reviewedAt: new Date(), reviewedById: adminId, rejectionReason: decision.reason },
      });
      await this.audit.log({ action: 'admin.account_document.reviewed', actorId: adminId, entityType: 'account_document', entityId: id, metadata: decision, ip }, tx);
      return publicAccountDocument(doc);
    });
  }
}
