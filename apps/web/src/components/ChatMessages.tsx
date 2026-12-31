'use client';

import { useState } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { ChatMessage } from '@/lib/types';
import { errorMessage } from './errors';
import { dateTime } from './OfferCard';

/** `path`: where a recording is asked for; the link it returns lasts a few minutes only. */
function VoiceMessage({ t, path, seconds }: { t: Dictionary; path: string; seconds: number | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function load() {
    setError(null);
    try {
      setUrl((await api.get<{ url: string }>(path)).url);
    } catch (err) {
      setError(errorMessage(t, err));
    }
  }
  if (url) return <audio controls autoPlay src={url} />;
  return (
    <>
      <button className="button small" type="button" onClick={load}>
        ▶ {t.chat.play} · {t.chat.voice.replace('{n}', String(seconds ?? '—'))}
      </button>
      {error && <small className="error">{error}</small>}
    </>
  );
}

export function ChatMessages<M extends ChatMessage>({ locale, t, items, audioPath, who }: { locale: Locale; t: Dictionary; items: M[]; audioPath: (m: M) => string; who?: (m: M) => string }) {
  return (
    <ol className="chat">
      {items.map((m) => (
        <li key={m.id} className={`bubble${m.mine ? ' mine' : ''}`}>
          {who && <small className="muted">{who(m)}</small>}
          {m.text !== null && (
            <p dir="auto" className="chat-text">
              {m.text}
            </p>
          )}
          {m.audio && <VoiceMessage t={t} path={audioPath(m)} seconds={m.audio.durationSec} />}
          {m.redacted && <small className="chat-hidden">🔒 {m.mine ? t.chat.redacted : t.chat.redactedTheirs}</small>}
          <small className="chat-time">{dateTime(m.createdAt, locale)}</small>
        </li>
      ))}
    </ol>
  );
}
