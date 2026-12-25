import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  PHOTO_MAX_BYTES,
  adminBookingsQuerySchema,
  adminDisputesQuerySchema,
  cancelBookingSchema,
  confirmReceiptSchema,
  deliveredSchema,
  openDisputeSchema,
  reportPaymentSchema,
  resolveDisputeSchema,
  reviewSchema,
} from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import type { UploadedFile as Upload } from '../storage/upload.service';
import { DeliveryService } from './delivery.service';
import { BookingsService } from './bookings.service';

const uuid = new ZodValidationPipe(z.uuid());
const pipe = <T extends z.ZodType>(s: T) => new ZodValidationPipe(s);
const ip = (req: Request) => req.ip ?? null;
const singlePhoto = FileInterceptor('file', { limits: { fileSize: PHOTO_MAX_BYTES, files: 1, fields: 1 } });

/** Every action returns the updated booking, as its participant sees it. */
@ApiTags('bookings')
@Controller('bookings/:id')
export class BookingActionsController {
  constructor(
    private readonly delivery: DeliveryService,
    private readonly bookings: BookingsService,
  ) {}

  @Post('start-pickup')
  @HttpCode(200)
  async startPickup(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.delivery.startPickup(me, ip(req), id);
    return this.bookings.get(me, id);
  }

  @Post('picked-up')
  @HttpCode(200)
  async pickedUp(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.delivery.pickedUp(me, ip(req), id);
    return this.bookings.get(me, id);
  }

  @Post('delivered')
  @HttpCode(200)
  async delivered(@Param('id', uuid) id: string, @Body(pipe(deliveredSchema)) body: z.output<typeof deliveredSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.delivery.delivered(me, ip(req), id, body.note);
    return this.bookings.get(me, id);
  }

  @Post('confirm-receipt')
  @HttpCode(200)
  async confirmReceipt(@Param('id', uuid) id: string, @Body(pipe(confirmReceiptSchema)) _body: unknown, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.delivery.confirmReceipt(me, ip(req), id);
    return this.bookings.get(me, id);
  }

  @Post('cancel')
  @HttpCode(200)
  async cancel(@Param('id', uuid) id: string, @Body(pipe(cancelBookingSchema)) body: z.output<typeof cancelBookingSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.delivery.cancel(me, ip(req), id, body.reason);
    return this.bookings.get(me, id);
  }

  @Post('payment')
  @HttpCode(200)
  async payment(@Param('id', uuid) id: string, @Body(pipe(reportPaymentSchema)) body: z.output<typeof reportPaymentSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.delivery.reportPayment(me, ip(req), id, body.method);
    return this.bookings.get(me, id);
  }

  @Post('review')
  review(@Param('id', uuid) id: string, @Body(pipe(reviewSchema)) body: z.output<typeof reviewSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.delivery.review(me, ip(req), id, body);
  }

  @Post('disputes')
  openDispute(@Param('id', uuid) id: string, @Body(pipe(openDisputeSchema)) body: z.output<typeof openDisputeSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.delivery.openDispute(me, ip(req), id, body);
  }

  @Get('disputes')
  async disputes(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    await this.bookings.get(me, id); // 404 unless participant or staff
    return this.delivery.disputesForBooking(me, id);
  }
}

@ApiTags('disputes')
@Controller('disputes/:id')
export class DisputesController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get()
  get(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.delivery.getDispute(me, id);
  }

  @Post('photos')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singlePhoto)
  photo(@Param('id', uuid) id: string, @UploadedFile() file: Upload | undefined, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.delivery.addDisputePhoto(me, ip(req), id, file);
  }
}

@ApiTags('admin')
@Controller('admin')
export class AdminDeliveryController {
  constructor(
    private readonly delivery: DeliveryService,
    private readonly bookings: BookingsService,
  ) {}

  @Get('stats')
  @Roles('ADMIN', 'SUPPORT')
  stats() {
    return this.delivery.stats();
  }

  @Get('bookings')
  @Roles('ADMIN', 'SUPPORT')
  listBookings(@Query(pipe(adminBookingsQuerySchema)) q: z.output<typeof adminBookingsQuerySchema>) {
    return this.delivery.adminBookings(q);
  }

  @Get('disputes')
  @Roles('ADMIN', 'SUPPORT')
  listDisputes(@Query(pipe(adminDisputesQuerySchema)) q: z.output<typeof adminDisputesQuerySchema>) {
    return this.delivery.adminDisputes(q);
  }

  /** Resolving changes the outcome of a transport: admins only. */
  @Post('disputes/:id/resolve')
  @Roles('ADMIN')
  @HttpCode(200)
  resolve(@Param('id', uuid) id: string, @Body(pipe(resolveDisputeSchema)) body: z.output<typeof resolveDisputeSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.delivery.resolveDispute(me, ip(req), id, body);
  }
}
