import { BadRequestException, ConflictException, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { MAX_REQUEST_PHOTOS, MAX_REQUEST_VIDEOS, PHOTO_MAX_BYTES, VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS } from '@alocamio/shared';
import type { MediaKind, Prisma } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import type { UploadedFile } from '../storage/upload.service';
import { processPhoto, processVideo } from './media-processing';

const LIMITS: Record<Exclude<MediaKind, 'AUDIO'>, number> = { PHOTO: MAX_REQUEST_PHOTOS, VIDEO: MAX_REQUEST_VIDEOS };

interface Prepared {
  kind: 'PHOTO' | 'VIDEO';
  files: { ext: string; data: Buffer; role: 'main' | 'thumb' }[];
  mimeType: string;
  width: number | null;
  height: number | null;
  durationSec: number | null;
}

/** Photos and a short video that help carriers understand the load. They never stand in for declared weights. */
@Injectable()
export class RequestMediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  private async prepare(file?: UploadedFile): Promise<Prepared> {
    if (!file || file.size === 0) throw new BadRequestException('file_required');
    const isVideo = file.buffer.length >= 8 && file.buffer.toString('latin1', 4, 8) === 'ftyp';
    if (isVideo) {
      if (file.size > VIDEO_MAX_BYTES) throw new PayloadTooLargeException('file_too_large');
      const v = processVideo(file.buffer, VIDEO_MAX_SECONDS);
      if ('error' in v) throw new BadRequestException(v.error);
      return { kind: 'VIDEO', files: [{ ext: v.ext, data: v.data, role: 'main' }], mimeType: v.mime, width: null, height: null, durationSec: v.durationSec };
    }
    if (file.size > PHOTO_MAX_BYTES) throw new PayloadTooLargeException('file_too_large');
    const p = await processPhoto(file.buffer);
    if (!p) throw new BadRequestException('file_type_not_allowed');
    return {
      kind: 'PHOTO',
      files: [
        { ext: 'webp', data: p.main, role: 'main' },
        { ext: 'webp', data: p.thumb, role: 'thumb' },
      ],
      mimeType: 'image/webp',
      width: p.width,
      height: p.height,
      durationSec: null,
    };
  }

  private async lockOwnDraft(tx: Prisma.TransactionClient, user: AuthUser, requestId: string): Promise<void> {
    const rows = await tx.$queryRaw<{ status: string; customer_id: string }[]>`
      SELECT status, customer_id FROM transport_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
    const row = rows[0];
    if (!row || row.customer_id !== user.id) throw new NotFoundException('request_not_found');
    if (row.status !== 'DRAFT') throw new ConflictException('request_not_editable');
  }

  async upload(user: AuthUser, ip: string | null, requestId: string, file?: UploadedFile) {
    // Cheap ownership check before doing any image work.
    const owner = await this.prisma.transportRequest.findUnique({ where: { id: requestId }, select: { customerId: true, status: true } });
    if (!owner || owner.customerId !== user.id) throw new NotFoundException('request_not_found');
    if (owner.status !== 'DRAFT') throw new ConflictException('request_not_editable');

    const prepared = await this.prepare(file);
    const stored: { key: string; sha256: string; role: 'main' | 'thumb'; size: number }[] = [];
    try {
      for (const f of prepared.files) {
        const { key, sha256 } = await this.storage.put('request-media', f.ext, f.data);
        stored.push({ key, sha256, role: f.role, size: f.data.length });
      }
      const main = stored.find((s) => s.role === 'main')!;
      const thumb = stored.find((s) => s.role === 'thumb');
      return await this.prisma.$transaction(async (tx) => {
        await this.lockOwnDraft(tx, user, requestId);
        const count = await tx.mediaAsset.count({ where: { requestId, kind: prepared.kind } });
        if (count >= LIMITS[prepared.kind]) throw new ConflictException(prepared.kind === 'PHOTO' ? 'too_many_photos' : 'too_many_videos');
        const asset = await tx.mediaAsset.create({
          data: {
            ownerId: user.id,
            requestId,
            kind: prepared.kind,
            storageKey: main.key,
            thumbKey: thumb?.key ?? null,
            mimeType: prepared.mimeType,
            sizeBytes: main.size,
            width: prepared.width,
            height: prepared.height,
            durationSec: prepared.durationSec,
            sha256: main.sha256,
          },
        });
        await this.audit.log(
          { action: 'request.media.uploaded', actorId: user.id, entityType: 'request', entityId: requestId, metadata: { mediaId: asset.id, kind: asset.kind }, ip },
          tx,
        );
        return { id: asset.id, kind: asset.kind, mimeType: asset.mimeType, width: asset.width, height: asset.height, durationSec: asset.durationSec };
      });
    } catch (e) {
      await Promise.all(stored.map((s) => this.storage.delete(s.key).catch(() => undefined)));
      throw e;
    }
  }

  async remove(user: AuthUser, ip: string | null, requestId: string, mediaId: string): Promise<void> {
    const asset = await this.prisma.$transaction(async (tx) => {
      await this.lockOwnDraft(tx, user, requestId);
      const a = await tx.mediaAsset.findFirst({ where: { id: mediaId, requestId } });
      if (!a) throw new NotFoundException('media_not_found');
      await tx.mediaAsset.delete({ where: { id: a.id } });
      await this.audit.log(
        { action: 'request.media.deleted', actorId: user.id, entityType: 'request', entityId: requestId, metadata: { mediaId }, ip },
        tx,
      );
      return a;
    });
    await Promise.all([asset.storageKey, asset.thumbKey].filter((k): k is string => !!k).map((k) => this.storage.delete(k).catch(() => undefined)));
  }
}
