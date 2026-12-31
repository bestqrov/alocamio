import { Body, Controller, Get, HttpCode, Module, Param, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { AUDIO_MAX_BYTES, messagesQuerySchema, paginationSchema, readConversationSchema, reportConversationSchema, resolveReportSchema, sendMessageSchema, voiceMessageFieldsSchema } from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import type { UploadedFile as Upload } from '../storage/upload.service';
import { OffersModule } from '../offers/offers.module';
import { MessagesService } from './messages.service';

const uuid = new ZodValidationPipe(z.uuid());
const pipe = <T extends z.ZodType>(s: T) => new ZodValidationPipe(s);
const ip = (req: Request) => req.ip ?? null;
const singleAudio = FileInterceptor('file', { limits: { fileSize: AUDIO_MAX_BYTES, files: 1, fields: 1 } });
const reportsQuery = paginationSchema.extend({ open: z.enum(['true', 'false']).default('true') });

/** A conversation is addressed by its offer. */
@ApiTags('conversations')
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly messages: MessagesService) {}

  @Get()
  list(@Query(pipe(paginationSchema)) q: z.output<typeof paginationSchema>, @CurrentUser() me: AuthUser) {
    return this.messages.list(me, q);
  }

  @Get('unread')
  unread(@CurrentUser() me: AuthUser) {
    return this.messages.unread(me);
  }

  @Get(':offerId')
  get(@Param('offerId', uuid) id: string, @Query(pipe(messagesQuerySchema)) q: z.output<typeof messagesQuerySchema>, @CurrentUser() me: AuthUser) {
    return this.messages.get(me, id, q.before);
  }

  @Post(':offerId/messages')
  send(@Param('offerId', uuid) id: string, @Body(pipe(sendMessageSchema)) body: z.output<typeof sendMessageSchema>, @CurrentUser() me: AuthUser) {
    return this.messages.sendText(me, id, body.text);
  }

  /** Multipart: `file` (+ optional `durationSec`). Only once there is a booking. */
  @Post(':offerId/voice')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleAudio)
  voice(@Param('offerId', uuid) id: string, @UploadedFile() file: Upload | undefined, @Body(pipe(voiceMessageFieldsSchema)) f: z.output<typeof voiceMessageFieldsSchema>, @CurrentUser() me: AuthUser) {
    return this.messages.sendVoice(me, id, f.durationSec, file);
  }

  @Get(':offerId/messages/:messageId/audio')
  audio(@Param('offerId', uuid) id: string, @Param('messageId', uuid) messageId: string, @CurrentUser() me: AuthUser) {
    return this.messages.audio(me, id, messageId);
  }

  @Post(':offerId/read')
  @HttpCode(204)
  async read(@Param('offerId', uuid) id: string, @Body(pipe(readConversationSchema)) body: z.output<typeof readConversationSchema>, @CurrentUser() me: AuthUser) {
    await this.messages.markRead(me, id, body.messageId);
  }

  @Post(':offerId/report')
  @HttpCode(204)
  async report(@Param('offerId', uuid) id: string, @Body(pipe(reportConversationSchema)) body: z.output<typeof reportConversationSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.messages.report(me, ip(req), id, body);
  }
}

@ApiTags('admin')
@Roles('ADMIN', 'SUPPORT')
@Controller('admin/message-reports')
export class AdminMessageReportsController {
  constructor(private readonly messages: MessagesService) {}

  @Get()
  list(@Query(pipe(reportsQuery)) q: z.output<typeof reportsQuery>) {
    return this.messages.reports(q, q.open === 'true');
  }

  @Get(':id')
  detail(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.messages.reportDetail(me, ip(req), id);
  }

  @Get(':id/messages/:messageId/audio')
  audio(@Param('id', uuid) id: string, @Param('messageId', uuid) messageId: string) {
    return this.messages.reportAudio(id, messageId);
  }

  @Post(':id/resolve')
  @HttpCode(204)
  async resolve(@Param('id', uuid) id: string, @Body(pipe(resolveReportSchema)) body: z.output<typeof resolveReportSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.messages.resolveReport(me, ip(req), id, body.note);
  }
}

@Module({
  imports: [OffersModule],
  controllers: [ConversationsController, AdminMessageReportsController],
  providers: [MessagesService],
})
export class MessagesModule {}
