import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module';
import { AdminRequestsController, AdminServicesController, CitiesController, RequestsController } from './requests.controller';
import { RequestsService } from './requests.service';
import { RequestMediaService } from './request-media.service';
import { RequestStateService } from './request-state.service';

@Module({
  imports: [PricingModule],
  controllers: [CitiesController, RequestsController, AdminRequestsController, AdminServicesController],
  providers: [RequestsService, RequestMediaService, RequestStateService],
  exports: [RequestsService, RequestStateService],
})
export class RequestsModule {}
