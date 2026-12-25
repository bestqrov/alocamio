import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  PayloadTooLargeException,
} from '@nestjs/common';
import { AUDIO_MAX_BYTES, AUDIO_MAX_SECONDS, extractFromText, moroccoToday, type VoicePurpose } from '@alocamio/shared';
import type { z } from 'zod';
import type { confirmVoiceRequestSchema, confirmVoiceTripSchema, voiceTextSchema, voiceUploadFieldsSchema } from '@alocamio/shared';
import { Prisma, type VoiceNote } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { ENV, Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import type { UploadedFile } from '../storage/upload.service';
import { RequestsService } from '../requests/requests.service';
import { TripsService } from '../offers/trips.service';
import { checkAudio } from './audio';
import { SttService } from './stt.service';

type UploadFields = z.output<typeof voiceUploadFieldsSchema>;
type TextInput = z.output<typeof voiceTextSchema>;
type ConfirmRequest = z.output<typeof confirmVoiceRequestSchema>;
type ConfirmTrip = z.output<typeof confirmVoiceTripSchema>;

const HOUR = 3_600_000;
const SWEEP_EVERY_MS = 15 * 60_000;

/**
 * Voice notes (spec §5): record with consent → private storage → speech-to-text → deterministic extraction →
 * the user corrects and confirms → only then a DRAFT request (or a trip) is created. Nothing is ever published here.
 */
@Injectable()
export class VoiceService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(VoiceService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly stt: SttService,
    private readonly requests: RequestsService,
    private readonly trips: TripsService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      this.sweep().catch((e: Error) => this.log.warn(`voice sweep failed: ${e.message}`));
    }, SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private requirePurposeRole(user: AuthUser, purpose: VoicePurpose): void {
    if (purpose === 'REQUEST' && !user.roles.includes('CUSTOMER')) throw new ForbiddenException('customer_role_required');
    if (purpose === 'TRIP' && !user.roles.some((r) => r === 'CARRIER' || r === 'COMPANY')) throw new ForbiddenException('carrier_role_required');
  }

  private extract(transcript: string | null): Prisma.InputJsonValue | undefined {
    return transcript ? (extractFromText(transcript, moroccoToday()) as unknown as Prisma.InputJsonValue) : undefined;
  }

  view(n: VoiceNote) {
    return {
      id: n.id,
      purpose: n.purpose,
      status: n.status,
      transcript: n.transcript,
      transcriptSource: n.transcriptSource,
      extraction: n.extraction,
      hasAudio: !!n.audioKey,
      durationSec: n.durationSec,
      audioDeleteBy: n.audioKey ? new Date(n.createdAt.getTime() + this.env.VOICE_AUDIO_RETENTION_HOURS * HOUR) : null,
      sttAvailable: this.stt.provider !== null,
      requestId: n.requestId,
      tripId: n.tripId,
      createdAt: n.createdAt,
    };
  }

  config() {
    return { sttAvailable: this.stt.provider !== null, audioRetentionHours: this.env.VOICE_AUDIO_RETENTION_HOURS, maxSeconds: AUDIO_MAX_SECONDS, maxBytes: AUDIO_MAX_BYTES };
  }

  async createFromAudio(user: AuthUser, ip: string | null, fields: UploadFields, file?: UploadedFile) {
    this.requirePurposeRole(user, fields.purpose);
    if (!file || file.size === 0) throw new BadRequestException('file_required');
    if (file.size > AUDIO_MAX_BYTES) throw new PayloadTooLargeException('file_too_large');
    const audio = checkAudio(file.buffer, fields.durationSec);
    if ('error' in audio) throw new BadRequestException(audio.error);

    const { key } = await this.storage.put('voice-notes', audio.ext, audio.data);
    try {
      const t = await this.stt.transcribe(audio.data, audio.mime, audio.ext);
      const note = await this.prisma.$transaction(async (tx) => {
        const n = await tx.voiceNote.create({
          data: {
            userId: user.id,
            purpose: fields.purpose,
            consentAt: new Date(),
            audioKey: key,
            audioMime: audio.mime,
            audioBytes: audio.data.length,
            durationSec: audio.durationSec,
            transcript: t?.text ?? null,
            transcriptSource: t ? 'STT' : null,
            sttProvider: t ? this.stt.provider : null,
            extraction: this.extract(t?.text ?? null),
          },
        });
        await this.audit.log({ action: 'voice.created', actorId: user.id, entityType: 'voice_note', entityId: n.id, metadata: { purpose: n.purpose, audio: true, stt: !!t }, ip }, tx);
        return n;
      });
      return this.view(note);
    } catch (e) {
      await this.storage.delete(key).catch(() => undefined);
      throw e;
    }
  }

  /** The manual path: the user types what they would have said. */
  async createFromText(user: AuthUser, ip: string | null, d: TextInput) {
    this.requirePurposeRole(user, d.purpose);
    const note = await this.prisma.$transaction(async (tx) => {
      const n = await tx.voiceNote.create({
        data: { userId: user.id, purpose: d.purpose, transcript: d.transcript, transcriptSource: 'TYPED', extraction: this.extract(d.transcript) },
      });
      await this.audit.log({ action: 'voice.created', actorId: user.id, entityType: 'voice_note', entityId: n.id, metadata: { purpose: n.purpose, audio: false }, ip }, tx);
      return n;
    });
    return this.view(note);
  }

  private async own(user: AuthUser, id: string): Promise<VoiceNote> {
    const n = await this.prisma.voiceNote.findUnique({ where: { id } });
    if (!n || n.userId !== user.id) throw new NotFoundException('voice_note_not_found');
    return n;
  }

  async get(user: AuthUser, id: string) {
    return this.view(await this.own(user, id));
  }

  /** Short-lived link so the user can replay their own recording while correcting it. */
  async audioUrl(user: AuthUser, id: string) {
    const n = await this.own(user, id);
    if (!n.audioKey || !n.audioMime) throw new NotFoundException('audio_not_found');
    const { token, expiresAt } = this.storage.sign({ key: n.audioKey, mime: n.audioMime, filename: `voice.${n.audioKey.split('.').pop()}` });
    return { url: `/api/v1/files/${token}`, expiresAt };
  }

  async updateTranscript(user: AuthUser, id: string, transcript: string) {
    const n = await this.own(user, id);
    const updated = await this.prisma.voiceNote.updateMany({
      where: { id: n.id, status: 'PENDING' },
      data: { transcript, transcriptSource: n.transcriptSource === 'TYPED' ? 'TYPED' : 'EDITED', extraction: this.extract(transcript) },
    });
    if (updated.count === 0) throw new ConflictException('voice_note_not_pending');
    return this.view(await this.own(user, id));
  }

  /** Marks the note confirmed inside the creating transaction; fails if it was confirmed or discarded meanwhile. */
  private markConfirmed(noteId: string, target: { requestId: string } | { tripId: string }) {
    return async (tx: Prisma.TransactionClient) => {
      const r = await tx.voiceNote.updateMany({
        where: { id: noteId, status: 'PENDING' },
        data: { status: 'CONFIRMED', confirmedAt: new Date(), ...target },
      });
      if (r.count === 0) throw new ConflictException('voice_note_not_pending');
    };
  }

  /** After the user's explicit confirmation: creates a DRAFT request from the fields they reviewed. Never publishes. */
  async confirmRequest(user: AuthUser, ip: string | null, id: string, d: ConfirmRequest) {
    const n = await this.own(user, id);
    if (n.purpose !== 'REQUEST') throw new BadRequestException('voice_purpose_mismatch');
    if (n.status !== 'PENDING') throw new ConflictException('voice_note_not_pending');
    const request = await this.requests.create(user, ip, d.draft, async (tx, requestId) => {
      await this.markConfirmed(n.id, { requestId })(tx);
      await this.audit.log({ action: 'voice.confirmed', actorId: user.id, entityType: 'voice_note', entityId: n.id, metadata: { requestId }, ip }, tx);
    });
    await this.dropAudio(n.id);
    return request;
  }

  /** After the user's explicit confirmation: creates the trip they reviewed (vehicle and capacity chosen by them). */
  async confirmTrip(user: AuthUser, ip: string | null, id: string, d: ConfirmTrip) {
    const n = await this.own(user, id);
    if (n.purpose !== 'TRIP') throw new BadRequestException('voice_purpose_mismatch');
    if (n.status !== 'PENDING') throw new ConflictException('voice_note_not_pending');
    const trip = await this.trips.create(user, ip, d.trip, async (tx, tripId) => {
      await this.markConfirmed(n.id, { tripId })(tx);
      await this.audit.log({ action: 'voice.confirmed', actorId: user.id, entityType: 'voice_note', entityId: n.id, metadata: { tripId }, ip }, tx);
    });
    await this.dropAudio(n.id);
    return trip;
  }

  /** Deletes the note, its transcript and its audio. Confirmed notes keep only the link to what they created. */
  async discard(user: AuthUser, ip: string | null, id: string): Promise<void> {
    const n = await this.own(user, id);
    if (n.status === 'CONFIRMED') {
      await this.dropAudio(n.id);
      await this.prisma.voiceNote.update({ where: { id: n.id }, data: { transcript: null, extraction: Prisma.DbNull } });
    } else {
      await this.prisma.voiceNote.delete({ where: { id: n.id } });
      if (n.audioKey) await this.storage.delete(n.audioKey).catch(() => undefined);
    }
    await this.audit.log({ action: 'voice.discarded', actorId: user.id, entityType: 'voice_note', entityId: n.id, ip });
  }

  private async dropAudio(noteId: string): Promise<void> {
    const n = await this.prisma.voiceNote.findUnique({ where: { id: noteId }, select: { audioKey: true } });
    if (!n?.audioKey) return;
    const r = await this.prisma.voiceNote.updateMany({ where: { id: noteId, audioKey: n.audioKey }, data: { audioKey: null, audioDeletedAt: new Date() } });
    if (r.count) await this.storage.delete(n.audioKey).catch(() => undefined);
  }

  /** Retention policy. Runs every 15 minutes; also callable directly (tests, admin tooling). */
  async sweep(now = new Date()): Promise<{ audioDeleted: number; notesDeleted: number }> {
    const audioCutoff = new Date(now.getTime() - this.env.VOICE_AUDIO_RETENTION_HOURS * HOUR);
    const noteCutoff = new Date(now.getTime() - this.env.VOICE_NOTE_RETENTION_DAYS * 24 * HOUR);
    let audioDeleted = 0;
    const withAudio = await this.prisma.voiceNote.findMany({ where: { audioKey: { not: null }, createdAt: { lt: audioCutoff } }, select: { id: true }, take: 500 });
    for (const { id } of withAudio) {
      await this.dropAudio(id);
      audioDeleted++;
    }
    const stale = await this.prisma.voiceNote.findMany({ where: { status: { not: 'CONFIRMED' }, createdAt: { lt: noteCutoff } }, select: { id: true, audioKey: true }, take: 500 });
    for (const s of stale) {
      await this.prisma.voiceNote.deleteMany({ where: { id: s.id, status: { not: 'CONFIRMED' } } });
      if (s.audioKey) await this.storage.delete(s.audioKey).catch(() => undefined);
    }
    return { audioDeleted, notesDeleted: stale.length };
  }
}
