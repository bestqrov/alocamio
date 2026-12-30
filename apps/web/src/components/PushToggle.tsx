'use client';

import { useEffect, useState } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { disablePush, enablePush, pushState, type PushState } from '@/lib/push';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';

/** Turns phone notifications on or off for this device. Hidden when the server has no keys for them. */
export function PushToggle({ locale, t }: { locale: Locale; t: Dictionary }) {
  const p = t.push;
  const { data: config } = useLoad<{ enabled: boolean; publicKey: string | null }>('/push/config', locale);
  const [state, setState] = useState<PushState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (config?.enabled) pushState(locale).then(setState, () => setState('off'));
  }, [config, locale]);

  if (!config?.enabled || !config.publicKey || !state || state === 'unsupported') return null;
  const key = config.publicKey;

  async function change() {
    setBusy(true);
    setError(null);
    try {
      if (state === 'on') {
        await disablePush();
        setState('off');
      } else setState(await enablePush(key, locale));
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <strong>🔔 {p.title}</strong>
      <p className="muted">{p[state]}</p>
      {(state === 'on' || state === 'off') && (
        <button className={`button${state === 'off' ? ' primary' : ' small'}`} type="button" disabled={busy} onClick={() => void change()}>
          {busy ? t.form.working : state === 'on' ? p.disable : p.enable}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
