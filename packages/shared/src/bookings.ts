import { z } from 'zod';
import { DISPUTE_OUTCOMES, DISPUTE_REASONS, PAYMENT_METHODS, REQUEST_STATUSES } from './constants';
import { paginationSchema } from './auth';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

/** Carrier: "I have delivered". An optional short note (e.g. who received the goods). */
export const deliveredSchema = z.object({ note: optionalText(500) }).strict();
/** Customer: "I have received the goods". Explicit, like every irreversible step. */
export const confirmReceiptSchema = z.object({ confirmed: z.literal(true) }).strict();
export const cancelBookingSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();
/** Declared by the carrier; the platform never claims to have seen the money (spec §10). */
export const reportPaymentSchema = z.object({ method: z.enum(PAYMENT_METHODS) }).strict();

export const openDisputeSchema = z
  .object({
    reason: z.enum(DISPUTE_REASONS),
    description: z.string().trim().min(10).max(2000),
  })
  .strict();

export const resolveDisputeSchema = z
  .object({
    outcome: z.enum(DISPUTE_OUTCOMES),
    note: z.string().trim().min(3).max(2000),
  })
  .strict();

export const reviewSchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    comment: optionalText(500),
  })
  .strict();

export const adminBookingsQuerySchema = paginationSchema.extend({ status: z.enum(REQUEST_STATUSES).optional() }).strict();
export const adminDisputesQuerySchema = paginationSchema.extend({ status: z.enum(['OPEN', 'RESOLVED']).optional() }).strict();
export const notificationsQuerySchema = paginationSchema.extend({ unread: z.enum(['true', 'false']).optional() }).strict();
export const markReadSchema = z
  .object({ ids: z.array(z.uuid()).min(1).max(100).optional(), all: z.literal(true).optional() })
  .strict()
  .refine((v) => !!v.ids !== !!v.all, { message: 'ids_or_all' });
