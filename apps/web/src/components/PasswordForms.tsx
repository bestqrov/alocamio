'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import { errorMessage } from './errors';

function useSubmit(t: Dictionary) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>, fn: (f: FormData) => Promise<unknown>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      await fn(new FormData(form));
      setDone(true);
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }
  const view = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );
  return { busy, done, submit, view };
}

const NewPassword = ({ t }: { t: Dictionary }) => (
  <label>
    {t.password.newPassword}
    <input name="newPassword" type="password" autoComplete="new-password" required />
    <small className="muted">{t.form.passwordHint}</small>
  </label>
);

/** Ask for a one-time code, then use it. The second form is always there: the code may arrive after the page was closed. */
export function ResetPassword({ locale, t }: { locale: Locale; t: Dictionary }) {
  const p = t.password;
  const [identifier, setIdentifier] = useState('');
  const ask = useSubmit(t);
  const reset = useSubmit(t);
  const who = (
    <label>
      {t.form.identifier}
      <input autoComplete="username" inputMode="email" dir="ltr" required value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
    </label>
  );
  if (reset.done) {
    return (
      <div className="stack">
        <p role="status">✅ {p.done}</p>
        <Link className="button primary" href={`/${locale}/login`}>
          {t.nav.login}
        </Link>
      </div>
    );
  }
  return (
    <div className="stack">
      <form className="card form" onSubmit={(e) => ask.submit(e, () => api.post('/auth/password/forgot', { identifier }))}>
        <h2>{p.step1}</h2>
        <p className="muted">{p.step1Hint}</p>
        {who}
        {ask.view}
        {ask.done ? (
          <p role="status">✅ {p.asked}</p>
        ) : (
          <button className="button primary" type="submit" disabled={ask.busy}>
            {ask.busy ? t.form.working : p.ask}
          </button>
        )}
      </form>
      <form className="card form" onSubmit={(e) => reset.submit(e, (f) => api.post('/auth/password/reset', { identifier, code: String(f.get('code') ?? ''), newPassword: String(f.get('newPassword') ?? '') }))}>
        <h2>{p.step2}</h2>
        {who}
        <label>
          {p.code}
          <input name="code" inputMode="numeric" autoComplete="one-time-code" dir="ltr" required maxLength={12} />
        </label>
        <NewPassword t={t} />
        {reset.view}
        <button className="button primary" type="submit" disabled={reset.busy}>
          {reset.busy ? t.form.working : p.save}
        </button>
      </form>
    </div>
  );
}

export function ChangePassword({ t }: { t: Dictionary }) {
  const p = t.password;
  const [open, setOpen] = useState(false);
  const { busy, done, submit, view } = useSubmit(t);
  return (
    <section className="card stack">
      <h2>{p.change}</h2>
      {done && <p role="status">✅ {p.changed}</p>}
      {!open && (
        <button className="button" type="button" onClick={() => setOpen(true)}>
          {p.change}
        </button>
      )}
      {open && (
        <form
          className="form"
          onSubmit={(e) =>
            submit(e, async (f) => {
              await api.post('/me/password', { currentPassword: String(f.get('currentPassword') ?? ''), newPassword: String(f.get('newPassword') ?? '') });
              setOpen(false);
            })
          }
        >
          <label>
            {p.current}
            <input name="currentPassword" type="password" autoComplete="current-password" required />
          </label>
          <NewPassword t={t} />
          {view}
          <div className="row-actions">
            <button className="button primary" type="submit" disabled={busy}>
              {busy ? t.form.working : p.save}
            </button>
            <button className="button" type="button" onClick={() => setOpen(false)}>
              {t.common.cancel}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
