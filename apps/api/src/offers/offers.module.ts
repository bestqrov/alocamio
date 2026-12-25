import { Module } from '@nestjs/common';
import { RequestsModule } from '../requests/requests.module';
import { OffersController, TripsController } from './offers.controller';
import { PartiesService } from './parties.service';
import { TripsService } from './trips.service';
import { OffersService } from './offers.service';
import { BookingsService } from './bookings.service';
import { DeliveryService } from './delivery.service';
import { AdminDeliveryController, BookingActionsController, DisputesController } from './delivery.controller';

@Module({
  imports: [RequestsModule],
  controllers: [TripsController, OffersController, BookingActionsController, DisputesController, AdminDeliveryController],
  providers: [PartiesService, TripsService, OffersService, BookingsService, DeliveryService],
  exports: [PartiesService, TripsService, OffersService],
})
export class OffersModule {}
