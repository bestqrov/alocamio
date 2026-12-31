import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { createWorkAreaSchema, updateWorkAreaSchema } from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser } from '../common/decorators';
import { WorkAreasService } from './work-areas.service';

const uuid = new ZodValidationPipe(z.uuid());
const ip = (req: Request) => req.ip ?? null;

@ApiTags('work-areas')
@Controller('work-areas')
export class WorkAreasController {
  constructor(private readonly areas: WorkAreasService) {}

  @Get()
  mine(@CurrentUser() me: AuthUser) {
    return this.areas.mine(me);
  }

  @Post()
  create(@Body(new ZodValidationPipe(createWorkAreaSchema)) body: z.output<typeof createWorkAreaSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.areas.create(me, ip(req), body);
  }

  @Patch(':id')
  update(@Param('id', uuid) id: string, @Body(new ZodValidationPipe(updateWorkAreaSchema)) body: z.output<typeof updateWorkAreaSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.areas.update(me, ip(req), id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.areas.remove(me, ip(req), id);
  }
}
