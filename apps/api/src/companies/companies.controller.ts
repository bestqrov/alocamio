import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  VERIFICATION_STATUSES,
  createCompanySchema,
  inviteMemberSchema,
  paginationSchema,
  reviewDecisionSchema,
  updateCompanySchema,
  type ReviewDecision,
} from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { CompaniesService } from './companies.service';

const uuid = new ZodValidationPipe(z.uuid());
const listQuery = paginationSchema.extend({ status: z.enum(VERIFICATION_STATUSES).optional() });
const actor = (me: AuthUser, req: Request) => ({ id: me.id, ip: req.ip ?? null });

@ApiTags('companies')
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Post()
  create(
    @Body(new ZodValidationPipe(createCompanySchema)) body: z.output<typeof createCompanySchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.companies.create(actor(me, req), body);
  }

  @Get('mine')
  mine(@CurrentUser() me: AuthUser) {
    return this.companies.mine(me.id);
  }

  @Get(':id')
  get(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.companies.get(me.id, id);
  }

  @Patch(':id')
  update(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(updateCompanySchema)) body: z.output<typeof updateCompanySchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.companies.update(actor(me, req), id, body);
  }

  @Get(':id/members')
  members(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.companies.members(me.id, id);
  }

  @Post(':id/members')
  invite(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(inviteMemberSchema)) body: z.output<typeof inviteMemberSchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.companies.invite(actor(me, req), id, body.identifier, body.role);
  }

  @Delete(':id/members/:memberId')
  @HttpCode(204)
  async remove(@Param('id', uuid) id: string, @Param('memberId', uuid) memberId: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.companies.removeMember(actor(me, req), id, memberId);
  }
}

@ApiTags('me')
@Controller('me/invitations')
export class InvitationsController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  list(@CurrentUser() me: AuthUser) {
    return this.companies.invitations(me.id);
  }

  @Post(':id/accept')
  @HttpCode(200)
  accept(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.companies.respond(actor(me, req), id, true);
  }

  @Post(':id/decline')
  @HttpCode(200)
  decline(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.companies.respond(actor(me, req), id, false);
  }
}

@ApiTags('admin')
@Roles('ADMIN')
@Controller('admin/companies')
export class AdminCompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  list(@Query(new ZodValidationPipe(listQuery)) q: z.output<typeof listQuery>) {
    return this.companies.list(q, q.status);
  }

  @Post(':id/review')
  @HttpCode(200)
  review(
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecision,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.companies.review(actor(me, req), id, body);
  }
}
