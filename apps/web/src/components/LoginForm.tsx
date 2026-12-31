'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { MeResponse } from '@alocamio/shared';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { ApiError, api } from '@/lib/api';
import { errorMessage } from './errors';

export function LoginForm({ locale, t }: { locale: Locale; t: Dictionary }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Shown once the password was accepted and the account asks for its second factor.
  const [needsOtp, setNeedsOtp] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.post<{ user: MeResponse }>('/auth/login', {
        identifier: String(form.get('identifier') ?? ''),
        password: String(form.get('password') ?? ''),
        ...(needsOtp ? { otp: String(form.get('otp') ?? '') } : {}),
      });
      router.push(`/${locale}/account`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'mfa_required') setNeedsOtp(true);
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={onSubmit} noValidate>
      <label>
        {t.form.identifier}
        <input name="identifier" autoComplete="username" inputMode="email" dir="ltr" required />
      </label>
      <label>
        {t.form.password}
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {needsOtp && (
        <label>
          {t.security.otp}
          <input name="otp" autoComplete="one-time-code" inputMode="numeric" dir="ltr" required autoFocus />
          <small className="muted">{t.security.otpHint}</small>
        </label>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="button primary" type="submit" disabled={busy}>
        {busy ? t.form.working : t.form.submitLogin}
      </button>
      <p>
        <Link href={`/${locale}/reset-password`}>{t.password.forgot}</Link>
      </p>
      <p>
        {t.form.noAccount} <Link href={`/${locale}/register`}>{t.nav.register}</Link>
      </p>
    </form>
  );
}
