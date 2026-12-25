import { Module } from '@nestjs/common';
import { RequestsModule } from '../requests/requests.module';
import { OffersController, TripsController } from './offers.controller';
import { PartiesService } from './parties.service';
import { TripsService } from './trips.service';
import { OffersService } from './offers.service';
import { BookingsService } from './bookings.service';

@Module({
  imports: [RequestsModule],
  controllers: [TripsController, OffersController],
  providers: [PartiesService, TripsService, OffersService, BookingsService],
  exports: [PartiesService, TripsService, OffersService],
})
export class OffersModule {}
