import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  VIDEO_MAX_BYTES,
  availableRequestsQuerySchema,
  cancelRequestSchema,
  myRequestsQuerySchema,
  paginationSchema,
  publishRequestSchema,
  requestDraftSchema,
  serviceAreaSchema,
  REQUEST_STATUSES,
  type RequestDraft,
} from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser, Public, Roles } from '../common/decorators';
import type { UploadedFile as Upload } from '../storage/upload.service';
import { RequestsService } from './requests.service';
import { RequestMediaService } from './request-media.service';

const uuid = new ZodValidationPipe(z.uuid());
const draft = new ZodValidationPipe(requestDraftSchema);
const ip = (req: Request) => req.ip ?? null;
const adminQuery = paginationSchema.extend({ status: z.enum(REQUEST_STATUSES).optional() });

/** In memory, one file, capped at the largest allowed (video); per-kind limits are checked afterwards. */
const singleMedia = FileInterceptor('file', { limits: { fileSize: VIDEO_MAX_BYTES, files: 1, fields: 2 } });

@ApiTags('cities')
@Controller('cities')
export class CitiesController {
  constructor(private readonly requests: RequestsService) {}

  @Public()
  @Get()
  async list() {
    const [cities, open] = await Promise.all([this.requests.cities(), this.requests.openServices()]);
    return cities.map(({ id, slug, nameAr, nameFr, zone, lat, lng }) => ({ id, slug, nameAr, nameFr, zone, lat, lng, services: open.get(zone) ?? [] }));
  }
}

@ApiTags('admin')
@Controller('admin/services')
@Roles('ADMIN')
export class AdminServicesController {
  constructor(private readonly requests: RequestsService) {}

  @Get()
  list() {
    return this.requests.serviceAreas();
  }

  @Put()
  set(@Body(new ZodValidationPipe(serviceAreaSchema)) body: z.output<typeof serviceAreaSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.requests.setServiceArea(me, ip(req), body);
  }
}

@ApiTags('requests')
@Controller('requests')
export class RequestsController {
  constructor(
    private readonly requests: RequestsService,
    private readonly media: RequestMediaService,
  ) {}

  @Post()
  @Roles('CUSTOMER')
  create(@Body(draft) body: RequestDraft, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.requests.create(me, ip(req), body);
  }

  @Get('mine')
  mine(@Query(new ZodValidationPipe(myRequestsQuerySchema)) q: z.output<typeof myRequestsQuerySchema>, @CurrentUser() me: AuthUser) {
    return this.requests.mine(me, q);
  }

  /** Feed for eligible carriers (verified carrier or verified-company manager with a verified vehicle that fits). */
  @Get('available')
  available(@Query(new ZodValidationPipe(availableRequestsQuerySchema)) q: z.output<typeof availableRequestsQuerySchema>, @CurrentUser() me: AuthUser) {
    return this.requests.available(me, q);
  }

  @Get(':id')
  get(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.requests.get(me, id);
  }

  /** Reference price (spec §7): an estimate, or the reason one cannot be given. */
  @Get(':id/estimate')
  estimate(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.requests.estimate(me, id);
  }

  @Put(':id')
  update(@Param('id', uuid) id: string, @Body(draft) body: RequestDraft, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.requests.update(me, ip(req), id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.requests.deleteDraft(me, ip(req), id);
  }

  @Post(':id/publish')
  @HttpCode(200)
  publish(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(publishRequestSchema)) _body: z.output<typeof publishRequestSchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.requests.publish(me, ip(req), id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(cancelRequestSchema)) body: z.output<typeof cancelRequestSchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.requests.cancel(me, ip(req), id, body.reason);
  }

  @Post(':id/media')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleMedia)
  uploadMedia(@Param('id', uuid) id: string, @UploadedFile() file: Upload | undefined, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.media.upload(me, ip(req), id, file);
  }

  @Delete(':id/media/:mediaId')
  @HttpCode(204)
  deleteMedia(@Param('id', uuid) id: string, @Param('mediaId', uuid) mediaId: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.media.remove(me, ip(req), id, mediaId);
  }
}

@ApiTags('admin')
@Controller('admin/requests')
@Roles('ADMIN', 'SUPPORT')
export class AdminRequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Get()
  list(@Query(new ZodValidationPipe(adminQuery)) q: z.output<typeof adminQuery>) {
    return this.requests.adminList(q);
  }
}
