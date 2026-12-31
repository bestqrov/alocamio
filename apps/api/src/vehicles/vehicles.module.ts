import { Module } from '@nestjs/common';
import { CompaniesModule } from '../companies/companies.module';
import { AdminVehiclesController, VehiclesController } from './vehicles.controller';
import { VehiclesService } from './vehicles.service';
import { DocumentsService } from './documents.service';
import { DocumentExpiryService } from './document-expiry.service';
import { VehicleAccessService } from './vehicle-access.service';

@Module({
  imports: [CompaniesModule],
  controllers: [VehiclesController, AdminVehiclesController],
  providers: [VehiclesService, DocumentsService, DocumentExpiryService, VehicleAccessService],
})
export class VehiclesModule {}
