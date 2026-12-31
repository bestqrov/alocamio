'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AUDIO_MAX_SECONDS, MESSAGE_MAX, MESSAGE_REPORT_REASONS } from '@alocamio/shared/constants';
import { formatMad } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { ApiError, api } from '@/lib/api';
import type { ChatMessage, Conversation } from '@/lib/types';
import { useRecorder } from '@/lib/use-recorder';
import { ChatMessages } from './ChatMessages';
import { chatName } from './ConversationsView';
import { errorMessage } from './errors';
import { cityLabel } from './RequestsList';

const REFRESH_MS = 8_000;

/** Adds messages by id, oldest first: refreshes overlap what is already on screen. */
function merge(a: ChatMessage[], b: ChatMessage[]): ChatMessage[] {
  const map = new Map([...a, ...b].map((m) => [m.id, m]));
  return [...map.values()].sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id));
}

export function Chat({ locale, t, offerId }: { locale: Locale; t: Dictionary; offerId: string }) {
  const c = t.chat;
  const router = useRouter();
  const [head, setHead] = useState<Conversation | null>(null);
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const readUpTo = useRef<string | null>(null);
  const loaded = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const d = await api.get<Conversation>(`/conversations/${offerId}`);
      setHead(d);
      setItems((old) => merge(old, d.items));
      if (!loaded.current) setHasMore(d.hasMore);
      loaded.current = true;
      setFailure(null);
      const last = d.items.at(-1);
      if (last && last.id !== readUpTo.current) {
        await api.post(`/conversations/${offerId}/read`, { messageId: last.id });
        readUpTo.current = last.id;
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace(`/${locale}/login`);
      // A lost connection keeps the conversation on screen; the next refresh tries again.
      else if (!loaded.current) setFailure(err);
    }
  }, [offerId, locale, router]);

  useEffect(() => {
    void refresh();
    const tick = () => document.visibilityState === 'visible' && void refresh();
    const id = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh]);

  // Follows new messages, not the older ones added above.
  const lastId = items.at(-1)?.id;
  useEffect(() => {
    if (lastId) end.current?.scrollIntoView({ block: 'end' });
  }, [lastId]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(t, err));
      if (err instanceof ApiError && err.status === 409) void refresh();
    } finally {
      setBusy(false);
    }
  }

  const { canRecord, recording, seconds, start, stop, cancel } = useRecorder(AUDIO_MAX_SECONDS, (r) => {
    const form = new FormData();
    form.append('durationSec', String(r.durationSec));
    form.append('file', r.blob, r.filename);
    void run(async () => {
      const m = await api.upload<ChatMessage>(`/conversations/${offerId}/voice`, form);
      setItems((old) => merge(old, [m]));
    });
  });

  function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    void run(async () => {
      const m = await api.post<ChatMessage>(`/conversations/${offerId}/messages`, { text: text.trim() });
      setText('');
      setItems((old) => merge(old, [m]));
    });
  }

  const older = () =>
    run(async () => {
      const d = await api.get<Conversation>(`/conversations/${offerId}?before=${items[0]!.id}`);
      setItems((old) => merge(d.items, old));
      setHasMore(d.hasMore);
    });

  function report(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const note = String(f.get('note') ?? '').trim();
    void run(async () => {
      await api.post(`/conversations/${offerId}/report`, { reason: String(f.get('reason')), ...(note ? { note } : {}) });
      setReporting(false);
      await refresh();
    });
  }

  if (failure) return <p className="error">{errorMessage(t, failure)}</p>;
  if (!head) return <p>{t.account.loading}</p>;
  const canReport = !head.reported && items.some((m) => m.side !== head.as);

  return (
    <div className="stack">
      <section className="card">
        <h1 className="chat-title">{chatName(t, head)}</h1>
        <p>
          {cityLabel(head.pickupCity, locale)} → {cityLabel(head.dropoffCity, locale)}
          {head.pickupDate && ` · ${head.pickupDate}`} · <strong>{formatMad(head.priceCentimes, locale)}</strong>
        </p>
        <Link href={head.bookingId ? `/${locale}/bookings/${head.bookingId}` : `/${locale}/requests/${head.requestId}`}>{head.bookingId ? c.seeBooking : c.seeRequest}</Link>
        {!head.contactsAllowed && <p className="muted">🔒 {c.hidden}</p>}
      </section>

      {hasMore && (
        <button className="button small" type="button" disabled={busy} onClick={older}>
          {c.older}
        </button>
      )}
      {items.length === 0 && head.canWrite && <p className="muted">{c.none}</p>}
      <ChatMessages locale={locale} t={t} items={items} audioPath={(m) => `/conversations/${offerId}/messages/${m.id}/audio`} />

      {head.canWrite ? (
        <form className="chat-form" onSubmit={send}>
          {recording ? (
            <div className="row-actions">
              <span className="recording" aria-live="polite">
                🔴 {seconds} / {AUDIO_MAX_SECONDS}
              </span>
              <button className="button small primary" type="button" onClick={stop}>
                {c.stop}
              </button>
              <button className="button small" type="button" onClick={cancel}>
                {c.cancel}
              </button>
            </div>
          ) : (
            <>
              <textarea aria-label={c.placeholder} placeholder={c.placeholder} dir="auto" rows={2} maxLength={MESSAGE_MAX} value={text} onChange={(e) => setText(e.target.value)} />
              <div className="row-actions">
                <button className="button small primary" type="submit" disabled={busy || !text.trim()}>
                  {busy ? t.form.working : c.send}
                </button>
                {head.contactsAllowed && canRecord && (
                  <button
                    className="button small"
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setError(null);
                      if (!(await start())) setError(t.voice.noMic);
                    }}
                  >
                    🎤 {c.record}
                  </button>
                )}
              </div>
              {!head.contactsAllowed && <small className="muted">{c.voiceLater}</small>}
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
      ) : (
        <p className="notice">{c.closed}</p>
      )}
      <div ref={end} />

      <footer className="stack">
        <small className="muted">{c.retention.replace('{n}', String(head.retentionDays))}</small>
        {head.reported && <p role="status">{c.reported}</p>}
        {canReport && !reporting && (
          <button className="button small danger chat-link" type="button" onClick={() => setReporting(true)}>
            {c.report}
          </button>
        )}
        {canReport && reporting && (
          <form className="card form" onSubmit={report}>
            <h2>{c.report}</h2>
            <p className="muted">{c.reportHint}</p>
            <label>
              {c.reportWhy}
              <select name="reason" required defaultValue="">
                <option value="">{c.reportChoose}</option>
                {MESSAGE_REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {c.reasons[r]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {c.reportNote} <small>{t.common.optional}</small>
              <textarea name="note" maxLength={500} />
            </label>
            <div className="row-actions">
              <button className="button danger" type="submit" disabled={busy}>
                {c.reportSend}
              </button>
              <button className="button" type="button" onClick={() => setReporting(false)}>
                {t.common.cancel}
              </button>
            </div>
          </form>
        )}
      </footer>
    </div>
  );
}
