'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { MeResponse, RegisterInput } from '@alocamio/shared';
import { PASSWORD_MIN } from '@alocamio/shared/constants';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import { errorMessage } from './errors';

export function RegisterForm({ locale, t, asCarrier = false }: { locale: Locale; t: Dictionary; asCarrier?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const body: RegisterInput = {
      fullName: String(form.get('fullName') ?? ''),
      phone: String(form.get('phone') ?? ''),
      ...(email ? { email } : {}),
      password: String(form.get('password') ?? ''),
      role: form.get('role') === 'CARRIER' ? 'CARRIER' : 'CUSTOMER',
      locale,
    };
    setBusy(true);
    setError(null);
    try {
      await api.post<{ user: MeResponse }>('/auth/register', body);
      router.push(`/${locale}/account`);
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={onSubmit} noValidate>
      <fieldset className="choices">
        <legend>{t.form.role}</legend>
        <label className="choice">
          <input type="radio" name="role" value="CUSTOMER" defaultChecked={!asCarrier} />
          {t.form.roleCustomer}
        </label>
        <label className="choice">
          <input type="radio" name="role" value="CARRIER" defaultChecked={asCarrier} />
          {t.form.roleCarrier}
        </label>
      </fieldset>
      <label>
        {t.form.fullName}
        <input name="fullName" autoComplete="name" required minLength={2} maxLength={80} />
      </label>
      <label>
        {t.form.phone}
        <input name="phone" type="tel" autoComplete="tel" inputMode="tel" dir="ltr" placeholder={t.form.phoneHint} required />
      </label>
      <label>
        {t.form.email}
        <input name="email" type="email" autoComplete="email" dir="ltr" />
      </label>
      <label>
        {t.form.password}
        <input name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} required />
        <small>{t.form.passwordHint}</small>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="button primary" type="submit" disabled={busy}>
        {busy ? t.form.working : t.form.submitRegister}
      </button>
      <p>
        {t.form.haveAccount} <Link href={`/${locale}/login`}>{t.nav.login}</Link>
      </p>
    </form>
  );
}
