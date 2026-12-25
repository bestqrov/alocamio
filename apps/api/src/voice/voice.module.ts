import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  AUDIO_MAX_BYTES,
  confirmVoiceRequestSchema,
  confirmVoiceTripSchema,
  updateTranscriptSchema,
  voiceTextSchema,
  voiceUploadFieldsSchema,
} from '@alocamio/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthUser, CurrentUser } from '../common/decorators';
import type { UploadedFile as Upload } from '../storage/upload.service';
import { RequestsModule } from '../requests/requests.module';
import { OffersModule } from '../offers/offers.module';
import { VoiceService } from './voice.service';
import { SttService } from './stt.service';

const uuid = new ZodValidationPipe(z.uuid());
const pipe = <T extends z.ZodType>(s: T) => new ZodValidationPipe(s);
const ip = (req: Request) => req.ip ?? null;
const singleAudio = FileInterceptor('file', { limits: { fileSize: AUDIO_MAX_BYTES, files: 1, fields: 3 } });

@ApiTags('voice')
@Controller('voice')
export class VoiceController {
  constructor(private readonly voice: VoiceService) {}

  @Get('config')
  config() {
    return this.voice.config();
  }

  /** Multipart: `file` + `purpose` + `consent=true` (+ optional `durationSec`). */
  @Post('notes')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(singleAudio)
  upload(
    @UploadedFile() file: Upload | undefined,
    @Body(pipe(voiceUploadFieldsSchema)) fields: z.output<typeof voiceUploadFieldsSchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.voice.createFromAudio(me, ip(req), fields, file);
  }

  @Post('notes/text')
  text(@Body(pipe(voiceTextSchema)) body: z.output<typeof voiceTextSchema>, @CurrentUser() me: AuthUser, @Req() req: Request) {
    return this.voice.createFromText(me, ip(req), body);
  }

  @Get('notes/:id')
  get(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.voice.get(me, id);
  }

  @Get('notes/:id/audio')
  audio(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser) {
    return this.voice.audioUrl(me, id);
  }

  @Patch('notes/:id')
  update(@Param('id', uuid) id: string, @Body(pipe(updateTranscriptSchema)) body: z.output<typeof updateTranscriptSchema>, @CurrentUser() me: AuthUser) {
    return this.voice.updateTranscript(me, id, body.transcript);
  }

  @Post('notes/:id/confirm-request')
  confirmRequest(
    @Param('id', uuid) id: string,
    @Body(pipe(confirmVoiceRequestSchema)) body: z.output<typeof confirmVoiceRequestSchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.voice.confirmRequest(me, ip(req), id, body);
  }

  @Post('notes/:id/confirm-trip')
  confirmTrip(
    @Param('id', uuid) id: string,
    @Body(pipe(confirmVoiceTripSchema)) body: z.output<typeof confirmVoiceTripSchema>,
    @CurrentUser() me: AuthUser,
    @Req() req: Request,
  ) {
    return this.voice.confirmTrip(me, ip(req), id, body);
  }

  @Delete('notes/:id')
  @HttpCode(204)
  async discard(@Param('id', uuid) id: string, @CurrentUser() me: AuthUser, @Req() req: Request) {
    await this.voice.discard(me, ip(req), id);
  }
}

@Module({
  imports: [RequestsModule, OffersModule],
  controllers: [VoiceController],
  providers: [VoiceService, SttService],
})
export class VoiceModule {}
