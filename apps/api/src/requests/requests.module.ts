import { Module } from '@nestjs/common';
import { AdminRequestsController, CitiesController, RequestsController } from './requests.controller';
import { RequestsService } from './requests.service';
import { RequestMediaService } from './request-media.service';
import { RequestStateService } from './request-state.service';

@Module({
  controllers: [CitiesController, RequestsController, AdminRequestsController],
  providers: [RequestsService, RequestMediaService, RequestStateService],
  exports: [RequestsService, RequestStateService],
})
export class RequestsModule {}
