import { Module } from '@nestjs/common';
import { RequestsModule } from '../requests/requests.module';
import { AvailabilitiesController, OffersController, TripsController } from './offers.controller';
import { PartiesService } from './parties.service';
import { TripsService } from './trips.service';
import { AvailabilitiesService } from './availabilities.service';
import { WorkAreasController } from './work-areas.controller';
import { WorkAreasService } from './work-areas.service';
import { OffersService } from './offers.service';
import { BookingsService } from './bookings.service';
import { DeliveryService } from './delivery.service';
import { AdminDeliveryController, BookingActionsController, DisputesController } from './delivery.controller';

@Module({
  imports: [RequestsModule],
  controllers: [TripsController, AvailabilitiesController, WorkAreasController, OffersController, BookingActionsController, DisputesController, AdminDeliveryController],
  providers: [PartiesService, TripsService, AvailabilitiesService, WorkAreasService, OffersService, BookingsService, DeliveryService],
  exports: [PartiesService, TripsService, AvailabilitiesService, WorkAreasService, OffersService],
})
export class OffersModule {}
