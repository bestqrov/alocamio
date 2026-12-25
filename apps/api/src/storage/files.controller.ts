import { Controller, Get, NotFoundException, Param, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../common/decorators';
import { StorageService } from './storage.service';

/**
 * Serves private files to holders of a valid signed token. Authorisation happens when the token is issued
 * (e.g. GET /vehicles/:id/documents/:docId/url), so this route needs no session.
 */
@ApiTags('files')
@Controller('files')
export class FilesController {
  constructor(private readonly storage: StorageService) {}

  @Public()
  @Get(':token')
  async download(@Param('token') token: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const file = this.storage.verify(token);
    if (!file) throw new NotFoundException('file_not_found');
    let opened;
    try {
      opened = await this.storage.open(file.key);
    } catch {
      throw new NotFoundException('file_not_found');
    }
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      // Even if a file were crafted to look like HTML, the browser must not run it.
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Referrer-Policy': 'no-referrer',
    });
    return new StreamableFile(opened.stream, {
      type: file.mime,
      length: opened.size,
      disposition: `attachment; filename="${file.filename.replace(/[^\w.-]/g, '_')}"`,
    });
  }
}
