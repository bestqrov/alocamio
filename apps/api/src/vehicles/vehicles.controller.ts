import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  DOCUMENT_MAX_BYTES,
  assignDriverSchema,
  createVehicleSchema,
  paginationSchema,
  reviewDecisionSchema,
  updateVehicleSchema,
  uploadDocumentSchema,
  type ReviewDecision,
} from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { VehiclesService } from './vehicles.service';
import { DocumentsService, type UploadedFile as UploadedDoc } from './documents.service';

const uuid = new ZodValidationPipe(z.uuid());
const mineQuery = paginationSchema.extend({ includeInactive: z.enum(['true', 'false']).default('false') });
const adminQuery = paginationSchema.extend({ status: z.enum(['PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'INACTIVE']).optional() });
const ip = (req: Request) => req.ip ?? null;

/** Multer keeps the file in memory (max 10 MB, one file) so its content can be checked before anything is written. */
const singleDocument = FileInterceptor('file', { limits: { fileSize: DOCUMENT_MAX_BYTES, files: 1, fields: 5 } });

@ApiTags('vehicles')
@Controller('vehicles')
export class VehiclesController {
  constructor(
    private readonly vehicles: VehiclesService,
    private readonly documents: DocumentsService,
  ) {}

  @Post()
  create(
    @Body(new ZodValidationPipe(createVehicleSchema)) body: z.output<typeof createVehicleSchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.vehicles.create(me, ip(req), body);
  }

  @Get()
  list(@Query(new ZodValidationPipe(mineQuery)) q: z.output<typeof mineQuery>, @CurrentUser() me: AuthUser) {
    return this.vehicles.listMine(me, q, q.includeInactive === 'true');
  }

  @Get(':id')
  get(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.vehicles.get(me, id);
  }

  @Patch(':id')
  update(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(updateVehicleSchema)) body: z.output<typeof updateVehicleSchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.vehicles.update(me, ip(req), id, body);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  deactivate(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.vehicles.deactivate(me, ip(req), id);
  }

  @Put(':id/driver')
  assignDriver(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(assignDriverSchema)) body: z.output<typeof assignDriverSchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.vehicles.assignDriver(me, ip(req), id, body.driverUserId);
  }

  // ---------- documents ----------

  @Post(':id/documents')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleDocument)
  upload(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(uploadDocumentSchema)) body: z.output<typeof uploadDocumentSchema>,
    @UploadedFile() file: UploadedDoc | undefined,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.documents.upload(me, ip(req), id, body, file);
  }

  @Get(':id/documents')
  documentsOf(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.documents.list(me, id);
  }

  @Get(':id/documents/:docId/url')
  documentUrl(@Param('id', uuid) id: string, @Param('docId', uuid) docId: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.documents.signedUrl(me, ip(req), id, docId);
  }

  @Delete(':id/documents/:docId')
  @HttpCode(204)
  async removeDocument(@Param('id', uuid) id: string, @Param('docId', uuid) docId: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.documents.remove(me, ip(req), id, docId);
  }
}

@ApiTags('admin')
@Roles('ADMIN')
@Controller('admin')
export class AdminVehiclesController {
  constructor(
    private readonly vehicles: VehiclesService,
    private readonly documents: DocumentsService,
  ) {}

  @Get('vehicles')
  list(@Query(new ZodValidationPipe(adminQuery)) q: z.output<typeof adminQuery>) {
    return this.vehicles.list(q, q.status);
  }

  @Post('vehicles/:id/review')
  @HttpCode(200)
  review(@Param('id', uuid) id: string, @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecision, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.vehicles.review(me.id, ip(req), id, body);
  }

  @Post('documents/:id/review')
  @HttpCode(200)
  reviewDocument(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecision,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.documents.review(me.id, ip(req), id, body);
  }
}
