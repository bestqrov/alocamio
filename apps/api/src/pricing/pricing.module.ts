import { Body, Controller, Get, HttpCode, Module, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { createPricingRulesSchema } from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { PricingService } from './pricing.service';

const uuid = new ZodValidationPipe(z.uuid());

/** Pricing rules are business decisions: only ADMIN may see or change them. */
@ApiTags('admin')
@Controller('admin/pricing-rules')
@Roles('ADMIN')
export class AdminPricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get()
  list() {
    return this.pricing.list();
  }

  @Post()
  create(@Body(new ZodValidationPipe(createPricingRulesSchema)) body: z.output<typeof createPricingRulesSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.pricing.create(me, req.ip ?? null, body.config, body.notes);
  }

  @Post(':id/activate')
  @HttpCode(200)
  activate(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.pricing.activate(me, req.ip ?? null, id);
  }

  /** Back to "needs a carrier's offer" everywhere, e.g. while rules are being reviewed. */
  @Post('deactivate')
  @HttpCode(204)
  deactivate(@CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.pricing.deactivateAll(me, req.ip ?? null);
  }
}

@Module({
  controllers: [AdminPricingController],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
