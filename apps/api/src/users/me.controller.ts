import { Body, Controller, Patch, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { updateProfileSchema, type MeResponse } from '@alocamio/shared';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { toMe } from '../auth/auth.service';

/** The signed-in user's own profile. Phone/email changes need verification and are not offered yet. */
@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Patch()
  async update(
    @CurrentUser() me: AuthUser,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: z.output<typeof updateProfileSchema>,
    @Req() req: Request,
  ): Promise<MeResponse> {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({ where: { id: me.id }, data: body, include: { roles: true } });
      await this.audit.log({ action: 'profile.updated', actorId: me.id, entityType: 'user', entityId: me.id, metadata: { fields: Object.keys(body) }, ip: req.ip }, tx);
      return toMe(user);
    });
  }
}
