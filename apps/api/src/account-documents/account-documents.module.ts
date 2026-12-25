import { Module } from '@nestjs/common';
import { CompaniesModule } from '../companies/companies.module';
import { AccountDocumentsService } from './account-documents.service';
import { AdminAccountDocumentsController, CarrierDocumentsController, CompanyDocumentsController } from './account-documents.controller';

@Module({
  imports: [CompaniesModule],
  controllers: [CarrierDocumentsController, CompanyDocumentsController, AdminAccountDocumentsController],
  providers: [AccountDocumentsService],
})
export class AccountDocumentsModule {}
