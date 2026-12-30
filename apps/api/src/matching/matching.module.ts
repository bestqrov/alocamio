import { Controller, Get, Module, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser } from '../common/decorators';
import { RequestsModule } from '../requests/requests.module';
import { OffersModule } from '../offers/offers.module';
import { MatchingService } from './matching.service';
import { MatchNotifier } from './match-notifier.service';

const uuid = new ZodValidationPipe(z.uuid());

@ApiTags('matching')
@Controller()
export class MatchingController {
  constructor(private readonly matching: MatchingService) {}

  @Get('trips/:id/matches')
  forTrip(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.matching.forTrip(me, id);
  }

  @Get('availabilities/:id/matches')
  forAvailability(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.matching.forAvailability(me, id);
  }

  @Get('requests/:id/matches')
  forRequest(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.matching.forRequest(me, id);
  }
}

@Module({
  imports: [RequestsModule, OffersModule],
  controllers: [MatchingController],
  providers: [MatchingService, MatchNotifier],
})
export class MatchingModule {}
