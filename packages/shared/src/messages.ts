import { z } from 'zod';
import { AUDIO_MAX_SECONDS, MESSAGE_MAX, MESSAGE_REPORT_REASONS, PASSWORD_MAX, RESET_CODE_DIGITS } from './constants';
import { passwordField } from './auth';

export const sendMessageSchema = z.object({ text: z.string().trim().min(1, { message: 'message_empty' }).max(MESSAGE_MAX) }).strict();

/** Multipart fields of a voice message. */
export const voiceMessageFieldsSchema = z.object({ durationSec: z.coerce.number().int().min(1).max(AUDIO_MAX_SECONDS + 5).optional() }).strict();

/** `before`: the oldest message already on screen, to load what came earlier. */
export const messagesQuerySchema = z.object({ before: z.uuid().optional() });

export const readConversationSchema = z.object({ messageId: z.uuid() }).strict();

export const reportConversationSchema = z.object({ reason: z.enum(MESSAGE_REPORT_REASONS), note: z.string().trim().max(500).optional() }).strict();
export const resolveReportSchema = z.object({ note: z.string().trim().min(3).max(500) }).strict();

export const forgotPasswordSchema = z.object({ identifier: z.string().trim().min(3).max(254) }).strict();
export const resetPasswordSchema = z
  .object({
    identifier: z.string().trim().min(3).max(254),
    /** Spaces are allowed: the code is read out in groups. */
    code: z
      .string()
      .transform((v) => v.replace(/[\s-]/g, '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)))
      .pipe(z.string().regex(new RegExp(`^\\d{${RESET_CODE_DIGITS}}$`), { message: 'invalid_reset_code' })),
    newPassword: passwordField,
  })
  .strict();
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(PASSWORD_MAX), newPassword: passwordField }).strict();
