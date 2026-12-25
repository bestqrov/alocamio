'use client';

import { useState, type FormEvent } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';

interface MfaStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
  sessionVerified: boolean;
}

/** Two-step sign-in (TOTP). Recommended for everyone, required for staff. */
export function SecurityPanel({ locale, t, staff }: { locale: Locale; t: Dictionary; staff: boolean }) {
  const s = t.security;
  const { data, reload } = useLoad<MfaStatus>('/auth/mfa', locale);
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(t, err));
    }
  }

  const enable = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') ?? '').replace(/\s/g, '');
    void run(async () => {
      const r = await api.post<{ recoveryCodes: string[] }>('/auth/mfa/enable', { code });
      setCodes(r.recoveryCodes);
      setSetup(null);
      await reload();
    });
  };

  const disable = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(async () => {
      await api.post('/auth/mfa/disable', { password: String(f.get('password') ?? ''), code: String(f.get('code') ?? '') });
      setDisabling(false);
      await reload();
    });
  };

  if (!data) return null;
  return (
    <section className="card stack">
      <h2>{s.title}</h2>
      <p>
        {data.enabled ? `✅ ${s.enabled}` : s.disabled} {staff && <small className="muted">{s.requiredForAdmin}</small>}
      </p>
      {data.enabled && !codes && <p className="muted">{s.recoveryLeft.replace('{n}', String(data.recoveryCodesLeft))}</p>}

      {codes && (
        <div className="notice">
          <strong>{s.recoveryTitle}</strong>
          <p>{s.recoveryHint}</p>
          <ul className="codes" dir="ltr">
            {codes.map((c) => (
              <li key={c}>
                <code>{c}</code>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!data.enabled && !setup && (
        <button className="button primary" type="button" onClick={() => run(async () => setSetup(await api.post('/auth/mfa/setup')))}>
          {s.start}
        </button>
      )}
      {setup && (
        <form className="form" onSubmit={enable}>
          <p>{s.step1}</p>
          <code className="secret" dir="ltr">
            {setup.secret.match(/.{1,4}/g)?.join(' ')}
          </code>
          <a className="button small" href={setup.otpauthUrl}>
            {s.openApp}
          </a>
          <label>
            {s.step2}
            <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} dir="ltr" required />
          </label>
          <button className="button primary" type="submit">
            {s.confirm}
          </button>
        </form>
      )}

      {data.enabled && !disabling && (
        <button className="button small danger" type="button" onClick={() => setDisabling(true)}>
          {s.disable}
        </button>
      )}
      {disabling && (
        <form className="form" onSubmit={disable}>
          <label>
            {s.password}
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <label>
            {s.code}
            <input name="code" autoComplete="one-time-code" dir="ltr" required />
          </label>
          <div className="row-actions">
            <button className="button danger" type="submit">
              {s.disable}
            </button>
            <button className="button" type="button" onClick={() => setDisabling(false)}>
              {t.common.cancel}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
