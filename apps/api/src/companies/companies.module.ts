import { Module } from '@nestjs/common';
import { AdminCompaniesController, CompaniesController, InvitationsController } from './companies.controller';
import { CompaniesService } from './companies.service';
import { MembershipService } from './membership.service';

@Module({
  controllers: [CompaniesController, InvitationsController, AdminCompaniesController],
  providers: [CompaniesService, MembershipService],
  exports: [MembershipService],
})
export class CompaniesModule {}
