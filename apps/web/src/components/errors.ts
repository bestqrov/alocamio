import type { Dictionary } from '@/i18n/dictionaries';
import { ApiError } from '@/lib/api';

/** Turns an API error code into a translated message; unknown codes fall back to the generic one. */
export function errorMessage(t: Dictionary, err: unknown): string {
  if (!(err instanceof ApiError)) return t.errors.generic;
  const codes = [err.issues[0]?.code, err.code];
  for (const code of codes) {
    if (code && code in t.errors) return t.errors[code as keyof Dictionary['errors']];
  }
  return t.errors.generic;
}
