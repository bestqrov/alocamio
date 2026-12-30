import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  OFFER_STATUSES,
  acceptOfferSchema,
  counterOfferSchema,
  createAvailabilitySchema,
  createOfferSchema,
  createTripSchema,
  myTripsQuerySchema,
  paginationSchema,
  reasonSchema,
  rejectOfferSchema,
  reviseOfferSchema,
  updateAvailabilitySchema,
  updateTripSchema,
} from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser } from '../common/decorators';
import { TripsService } from './trips.service';
import { AvailabilitiesService } from './availabilities.service';
import { OffersService } from './offers.service';
import { BookingsService } from './bookings.service';

const uuid = new ZodValidationPipe(z.uuid());
const ip = (req: Request) => req.ip ?? null;
const pipe = <T extends z.ZodType>(s: T) => new ZodValidationPipe(s);
const myOffersQuery = paginationSchema.extend({ status: z.enum(OFFER_STATUSES).optional() }).strict();

@ApiTags('trips')
@Controller('trips')
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @Post()
  create(@Body(pipe(createTripSchema)) body: z.output<typeof createTripSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.trips.create(me, ip(req), body);
  }

  @Get('mine')
  mine(@Query(pipe(myTripsQuerySchema)) q: z.output<typeof myTripsQuerySchema>, @CurrentUser() me: AuthUser) {
    return this.trips.mine(me, q);
  }

  @Get(':id')
  get(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.trips.get(me, id);
  }

  @Patch(':id')
  update(@Param('id', uuid) id: string, @Body(pipe(updateTripSchema)) body: z.output<typeof updateTripSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.trips.update(me, ip(req), id, body);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Param('id', uuid) id: string, @Body(pipe(reasonSchema)) body: z.output<typeof reasonSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.trips.cancel(me, ip(req), id, body.reason);
  }

  @Post(':id/depart')
  @HttpCode(200)
  depart(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.trips.depart(me, ip(req), id);
  }

  @Post(':id/complete')
  @HttpCode(200)
  complete(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.trips.complete(me, ip(req), id);
  }

  /** The way back after an intercity booking, for the carrier to announce or ignore. */
  @Get('return-suggestion/:bookingId')
  returnSuggestion(@Param('bookingId', uuid) bookingId: string, @CurrentUser() me: AuthUser) {
    return this.trips.returnSuggestion(me, bookingId);
  }
}

@ApiTags('availabilities')
@Controller('availabilities')
export class AvailabilitiesController {
  constructor(private readonly availabilities: AvailabilitiesService) {}

  @Post()
  create(@Body(pipe(createAvailabilitySchema)) body: z.output<typeof createAvailabilitySchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.availabilities.create(me, ip(req), body);
  }

  @Get('mine')
  mine(@Query(pipe(paginationSchema)) q: z.output<typeof paginationSchema>, @CurrentUser() me: AuthUser) {
    return this.availabilities.mine(me, q);
  }

  @Patch(':id')
  update(@Param('id', uuid) id: string, @Body(pipe(updateAvailabilitySchema)) body: z.output<typeof updateAvailabilitySchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.availabilities.update(me, ip(req), id, body);
  }

  @Post(':id/end')
  @HttpCode(200)
  end(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.availabilities.end(me, ip(req), id);
  }
}

@ApiTags('offers')
@Controller()
export class OffersController {
  constructor(
    private readonly offers: OffersService,
    private readonly bookings: BookingsService,
  ) {}

  @Post('requests/:id/offers')
  create(@Param('id', uuid) id: string, @Body(pipe(createOfferSchema)) body: z.output<typeof createOfferSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.offers.create(me, ip(req), id, body);
  }

  @Get('requests/:id/offers')
  list(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.offers.listForRequest(me, id);
  }

  @Get('requests/:id/booking')
  bookingForRequest(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.bookings.forRequest(me, id);
  }

  @Get('offers/mine')
  mine(@Query(pipe(myOffersQuery)) q: z.output<typeof myOffersQuery>, @CurrentUser() me: AuthUser) {
    return this.offers.mine(me, q);
  }

  @Patch('offers/:id')
  revise(@Param('id', uuid) id: string, @Body(pipe(reviseOfferSchema)) body: z.output<typeof reviseOfferSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.offers.revise(me, ip(req), id, body);
  }

  @Post('offers/:id/withdraw')
  @HttpCode(200)
  withdraw(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.offers.withdraw(me, ip(req), id);
  }

  @Post('offers/:id/reject')
  @HttpCode(200)
  reject(@Param('id', uuid) id: string, @Body(pipe(rejectOfferSchema)) body: z.output<typeof rejectOfferSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.offers.reject(me, ip(req), id, body.reason);
  }

  @Post('offers/:id/counter')
  @HttpCode(200)
  counter(@Param('id', uuid) id: string, @Body(pipe(counterOfferSchema)) body: z.output<typeof counterOfferSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.offers.counter(me, ip(req), id, body);
  }

  @Post('offers/:id/accept')
  @HttpCode(200)
  accept(@Param('id', uuid) id: string, @Body(pipe(acceptOfferSchema)) body: z.output<typeof acceptOfferSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.offers.accept(me, ip(req), id, new Date(body.seenUpdatedAt));
  }

  @Get('bookings/mine')
  bookingsMine(@Query(pipe(paginationSchema)) q: z.output<typeof paginationSchema>, @CurrentUser() me: AuthUser) {
    return this.bookings.mine(me, q);
  }

  @Get('bookings/:id')
  booking(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.bookings.get(me, id);
  }
}
