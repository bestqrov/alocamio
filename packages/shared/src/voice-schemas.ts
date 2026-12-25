import { z } from 'zod';
import { AUDIO_MAX_SECONDS, VOICE_PURPOSES, VOICE_TRANSCRIPT_MAX } from './constants';
import { requestDraftSchema } from './requests';
import { createTripSchema } from './offers';

const transcript = z.string().trim().min(1).max(VOICE_TRANSCRIPT_MAX);

/** Multipart fields sent with a recording (all strings). The consent box must be ticked to store audio. */
export const voiceUploadFieldsSchema = z
  .object({
    purpose: z.enum(VOICE_PURPOSES),
    consent: z.literal('true'),
    /** Reported by the recorder; only used for containers whose length the server cannot read. */
    durationSec: z.coerce.number().int().min(1).max(AUDIO_MAX_SECONDS).optional(),
  })
  .strict();

/** Typed instead of spoken: the manual path that is always available (spec §5). */
export const voiceTextSchema = z.object({ purpose: z.enum(VOICE_PURPOSES), transcript }).strict();
export const updateTranscriptSchema = z.object({ transcript }).strict();

/** The user has read the summary, corrected it, and confirms. A request is created as a DRAFT; publishing stays separate. */
export const confirmVoiceRequestSchema = z.object({ confirmed: z.literal(true), draft: requestDraftSchema }).strict();
export const confirmVoiceTripSchema = z.object({ confirmed: z.literal(true), trip: createTripSchema }).strict();
