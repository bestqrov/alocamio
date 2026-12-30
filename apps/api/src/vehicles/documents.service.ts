import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { ReviewDecision } from '@alocamio/shared';
import type { VehicleDocument, VehicleDocumentType } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { DocumentUploadService, type UploadedFile } from '../storage/upload.service';
import { VehicleAccessService } from './vehicle-access.service';

export type { UploadedFile };

/** What clients see. The storage key and hash stay internal. */
export function publicDocument(d: VehicleDocument) {
  return {
    id: d.id,
    vehicleId: d.vehicleId,
    type: d.type,
    mimeType: d.mimeType,
    sizeBytes: d.sizeBytes,
    expiresOn: d.expiresOn ? d.expiresOn.toISOString().slice(0, 10) : null,
    status: d.status,
    rejectionReason: d.rejectionReason,
    createdAt: d.createdAt,
  };
}

const FILE_NAMES: Record<VehicleDocumentType, string> = {
  CARTE_GRISE: 'carte-grise',
  INSURANCE: 'assurance',
  TECHNICAL_INSPECTION: 'visite-technique',
  TRANSPORT_AUTHORIZATION: 'autorisation-transport',
  TRAILER_CARTE_GRISE: 'carte-grise-remorque',
  TRAILER_INSURANCE: 'assurance-remorque',
  TRAILER_TECHNICAL_INSPECTION: 'visite-technique-remorque',
  SANITARY_APPROVAL: 'agrement-sanitaire',
  OTHER: 'document',
};

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly access: VehicleAccessService,
    private readonly uploads: DocumentUploadService,
  ) {}

  async upload(user: AuthUser, ip: string | null, vehicleId: string, meta: { type: VehicleDocumentType; expiresOn?: string }, file?: UploadedFile) {
    const vehicle = await this.access.forManage(user, vehicleId);
    if (vehicle.status === 'INACTIVE') throw new ConflictException('vehicle_inactive');
    const stored = await this.uploads.store('vehicle-docs', file);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const doc = await tx.vehicleDocument.create({
          data: {
            vehicleId,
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
          { action: 'vehicle.document.uploaded', actorId: user.id, entityType: 'vehicle_document', entityId: doc.id, metadata: { vehicleId, type: meta.type }, ip },
          tx,
        );
        return publicDocument(doc);
      });
    } catch (e) {
      await this.uploads.discard(stored.key); // no orphan files when the database write fails
      throw e;
    }
  }

  async list(user: AuthUser, vehicleId: string) {
    await this.access.forView(user, vehicleId);
    const docs = await this.prisma.vehicleDocument.findMany({ where: { vehicleId }, orderBy: { createdAt: 'desc' } });
    return docs.map(publicDocument);
  }

  /**
   * Issues a short-lived download link after checking access. Drivers of the company may see the vehicle
   * but not its documents: only managers, the owner and admins can open them. Every issued link is audited.
   */
  async signedUrl(user: AuthUser, ip: string | null, vehicleId: string, documentId: string) {
    const isAdmin = user.roles.includes('ADMIN');
    if (!isAdmin) await this.access.forManage(user, vehicleId);
    const doc = await this.prisma.vehicleDocument.findFirst({ where: { id: documentId, vehicleId } });
    if (!doc) throw new NotFoundException('document_not_found');

    const ext = doc.storageKey.split('.').pop();
    const { token, expiresAt } = this.storage.sign({ key: doc.storageKey, mime: doc.mimeType, filename: `${FILE_NAMES[doc.type]}.${ext}` });
    await this.audit.log({ action: 'vehicle.document.accessed', actorId: user.id, entityType: 'vehicle_document', entityId: doc.id, metadata: { asAdmin: isAdmin }, ip });
    return { url: `/api/v1/files/${token}`, expiresAt };
  }

  /** Owners may withdraw a document that is still pending or was rejected. Approved documents are kept as evidence. */
  async remove(user: AuthUser, ip: string | null, vehicleId: string, documentId: string) {
    await this.access.forManage(user, vehicleId);
    const doc = await this.prisma.vehicleDocument.findFirst({ where: { id: documentId, vehicleId } });
    if (!doc) throw new NotFoundException('document_not_found');
    if (doc.status === 'APPROVED') throw new ConflictException('approved_document_is_kept');
    await this.prisma.$transaction(async (tx) => {
      await tx.vehicleDocument.delete({ where: { id: doc.id } });
      await this.audit.log({ action: 'vehicle.document.deleted', actorId: user.id, entityType: 'vehicle_document', entityId: doc.id, metadata: { vehicleId, type: doc.type }, ip }, tx);
    });
    await this.storage.delete(doc.storageKey);
  }

  async review(adminId: string, ip: string | null, documentId: string, decision: ReviewDecision) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.vehicleDocument.findUnique({ where: { id: documentId }, select: { id: true } }))) throw new NotFoundException('document_not_found');
      const doc = await tx.vehicleDocument.update({
        where: { id: documentId },
        data:
          decision.decision === 'approve'
            ? { status: 'APPROVED', reviewedAt: new Date(), reviewedById: adminId, rejectionReason: null }
            : { status: 'REJECTED', reviewedAt: new Date(), reviewedById: adminId, rejectionReason: decision.reason },
      });
      await this.audit.log({ action: 'admin.document.reviewed', actorId: adminId, entityType: 'vehicle_document', entityId: documentId, metadata: decision, ip }, tx);
      return publicDocument(doc);
    });
  }
}
