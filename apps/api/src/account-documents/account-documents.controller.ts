import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  DOCUMENT_MAX_BYTES,
  paginationSchema,
  reviewDecisionSchema,
  uploadCarrierDocumentSchema,
  uploadCompanyDocumentSchema,
  type ReviewDecision,
} from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import type { UploadedFile as Upload } from '../storage/upload.service';
import { AccountDocumentsService } from './account-documents.service';

const uuid = new ZodValidationPipe(z.uuid());
const ip = (req: Request) => req.ip ?? null;
const singleDocument = FileInterceptor('file', { limits: { fileSize: DOCUMENT_MAX_BYTES, files: 1, fields: 5 } });
const adminQuery = paginationSchema.extend({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() });

@ApiTags('carrier')
@Roles('CARRIER')
@Controller('carrier/documents')
export class CarrierDocumentsController {
  constructor(private readonly docs: AccountDocumentsService) {}

  @Post()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleDocument)
  upload(
    @Body(new ZodValidationPipe(uploadCarrierDocumentSchema)) body: z.output<typeof uploadCarrierDocumentSchema>,
    @UploadedFile() file: Upload | undefined,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.docs.upload(me, ip(req), { kind: 'carrier', userId: me.id }, body, file);
  }

  @Get()
  list(@CurrentUser() me: AuthUser) {
    return this.docs.list(me, { kind: 'carrier', userId: me.id });
  }

  @Get(':id/url')
  url(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.docs.signedUrl(me, ip(req), { kind: 'carrier', userId: me.id }, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.docs.remove(me, ip(req), { kind: 'carrier', userId: me.id }, id);
  }
}

@ApiTags('companies')
@Controller('companies/:companyId/documents')
export class CompanyDocumentsController {
  constructor(private readonly docs: AccountDocumentsService) {}

  @Post()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleDocument)
  upload(
    @Param('companyId', uuid) companyId: string,
    @Body(new ZodValidationPipe(uploadCompanyDocumentSchema)) body: z.output<typeof uploadCompanyDocumentSchema>,
    @UploadedFile() file: Upload | undefined,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.docs.upload(me, ip(req), { kind: 'company', companyId }, body, file);
  }

  @Get()
  list(@Param('companyId', uuid) companyId: string, @CurrentUser() me: AuthUser) {
    return this.docs.list(me, { kind: 'company', companyId });
  }

  @Get(':id/url')
  url(@Param('companyId', uuid) companyId: string, @Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.docs.signedUrl(me, ip(req), { kind: 'company', companyId }, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('companyId', uuid) companyId: string, @Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.docs.remove(me, ip(req), { kind: 'company', companyId }, id);
  }
}

@ApiTags('admin')
@Roles('ADMIN')
@Controller('admin/account-documents')
export class AdminAccountDocumentsController {
  constructor(private readonly docs: AccountDocumentsService) {}

  @Get()
  list(@Query(new ZodValidationPipe(adminQuery)) q: z.output<typeof adminQuery>) {
    return this.docs.adminList(q, q.status);
  }

  @Get(':id/url')
  url(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.docs.signedUrl(me, ip(req), null, id);
  }

  @Post(':id/review')
  @HttpCode(200)
  review(@Param('id', uuid) id: string, @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecision, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.docs.review(me.id, ip(req), id, body);
  }
}
