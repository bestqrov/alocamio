import { BadRequestException, Injectable, PayloadTooLargeException } from '@nestjs/common';
import { DOCUMENT_MAX_BYTES } from '@alocamio/shared';
import { detectFileType, extensionMatches, type DetectedType } from './file-type';
import { StorageService } from './storage.service';

export interface UploadedFile {
  originalname: string;
  size: number;
  buffer: Buffer;
}

export interface StoredDocument {
  key: string;
  sha256: string;
  mime: DetectedType['mime'];
  size: number;
}

/** Validates an uploaded document by content and extension, then stores it under a random key. */
@Injectable()
export class DocumentUploadService {
  constructor(private readonly storage: StorageService) {}

  async store(prefix: string, file?: UploadedFile): Promise<StoredDocument> {
    if (!file || file.size === 0) throw new BadRequestException('file_required');
    if (file.size > DOCUMENT_MAX_BYTES) throw new PayloadTooLargeException('file_too_large');
    const detected = detectFileType(file.buffer);
    if (!detected) throw new BadRequestException('file_type_not_allowed');
    if (!extensionMatches(file.originalname, detected)) throw new BadRequestException('file_extension_mismatch');
    const { key, sha256 } = await this.storage.put(prefix, detected.ext, file.buffer);
    return { key, sha256, mime: detected.mime, size: file.size };
  }

  /** Removes a stored file when the database write that should reference it failed. */
  discard(key: string): Promise<void> {
    return this.storage.delete(key);
  }
}
