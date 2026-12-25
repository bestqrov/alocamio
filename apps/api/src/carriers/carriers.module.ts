import { Module } from '@nestjs/common';
import { AdminCarriersController, CarrierProfileController } from './carriers.controller';
import { CarriersService } from './carriers.service';

@Module({
  controllers: [CarrierProfileController, AdminCarriersController],
  providers: [CarriersService],
})
export class CarriersModule {}
