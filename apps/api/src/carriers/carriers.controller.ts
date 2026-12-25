import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { VERIFICATION_STATUSES, carrierProfileSchema, paginationSchema, reviewDecisionSchema, type ReviewDecision } from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { CarriersService } from './carriers.service';

const uuid = z.uuid();
const listQuery = paginationSchema.extend({ status: z.enum(VERIFICATION_STATUSES).optional() });

@ApiTags('carrier')
@Roles('CARRIER')
@Controller('carrier/profile')
export class CarrierProfileController {
  constructor(private readonly carriers: CarriersService) {}

  @Get()
  mine(@CurrentUser() me: AuthUser) {
    return this.carriers.mine(me.id);
  }

  @Put()
  save(
    @CurrentUser() me: AuthUser,
    @Body(new ZodValidationPipe(carrierProfileSchema)) body: z.output<typeof carrierProfileSchema>,
    @Req() req: Request,
  ) {
    return this.carriers.save(me.id, body, req.ip ?? null);
  }
}

@ApiTags('admin')
@Roles('ADMIN')
@Controller('admin/carriers')
export class AdminCarriersController {
  constructor(private readonly carriers: CarriersService) {}

  @Get()
  list(@Query(new ZodValidationPipe(listQuery)) q: z.output<typeof listQuery>) {
    return this.carriers.list(q, q.status);
  }

  @Post(':userId/review')
  @HttpCode(200)
  review(
    @Param('userId', new ZodValidationPipe(uuid)) userId: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecision,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.carriers.review(me.id, userId, body, req.ip ?? null);
  }
}
