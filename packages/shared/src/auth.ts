import { z } from 'zod';
import { normalizeMoroccanPhone } from './phone';
import { LOCALES, SELF_ASSIGNABLE_ROLES } from './roles';
import { PASSWORD_MAX, PASSWORD_MIN } from './constants';

export { PASSWORD_MIN, PASSWORD_MAX };

export const phoneField = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const normalized = normalizeMoroccanPhone(value);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'invalid_phone' });
      return z.NEVER;
    }
    return normalized;
  });

export const emailField = z.string().trim().toLowerCase().pipe(z.email({ message: 'invalid_email' }).max(254));

export const passwordField = z
  .string()
  .min(PASSWORD_MIN, { message: 'password_too_short' })
  .max(PASSWORD_MAX, { message: 'password_too_long' });

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, { message: 'name_too_short' }).max(80),
    phone: phoneField.optional(),
    email: emailField.optional(),
    password: passwordField,
    role: z.enum(SELF_ASSIGNABLE_ROLES).default('CUSTOMER'),
    locale: z.enum(LOCALES).default('ar'),
  })
  .strict()
  .refine((v) => v.phone !== undefined || v.email !== undefined, {
    message: 'phone_or_email_required',
    path: ['phone'],
  });
export type RegisterInput = z.input<typeof registerSchema>;
export type RegisterData = z.output<typeof registerSchema>;

/** Login with a phone number or an email address in a single field. */
export const loginSchema = z
  .object({
    identifier: z.string().trim().min(3).max(254),
    password: z.string().min(1).max(PASSWORD_MAX),
    /** Second factor, for accounts that enabled it: a 6-digit code or a recovery code. */
    otp: z.string().trim().min(6).max(20).optional(),
  })
  .strict();
export type LoginInput = z.input<typeof loginSchema>;

export type Identifier = { kind: 'phone'; value: string } | { kind: 'email'; value: string };

export function parseIdentifier(raw: string): Identifier | null {
  const trimmed = raw.trim();
  if (trimmed.includes('@')) {
    const email = emailField.safeParse(trimmed);
    return email.success ? { kind: 'email', value: email.data } : null;
  }
  const phone = normalizeMoroccanPhone(trimmed);
  return phone ? { kind: 'phone', value: phone } : null;
}

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type Pagination = z.output<typeof paginationSchema>;

/** Public shape of the signed-in user returned by the API. Never includes secrets. */
export interface MeResponse {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  locale: 'ar' | 'fr';
  roles: string[];
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
  mfaEnabled: boolean;
}
