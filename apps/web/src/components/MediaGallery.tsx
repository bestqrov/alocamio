'use client';

import { useState, type ChangeEvent } from 'react';
import { MAX_REQUEST_PHOTOS, MAX_REQUEST_VIDEOS } from '@alocamio/shared/constants';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { OwnerRequest, RequestMedia } from '@/lib/types';
import { errorMessage } from './errors';

/** Photos/video of a request. Links are short-lived signed URLs issued by the API. */
export function MediaGallery({
  t,
  requestId,
  media,
  onChange,
  editable = false,
}: {
  t: Dictionary;
  requestId: string;
  media: RequestMedia[];
  onChange?: (m: RequestMedia[]) => void;
  editable?: boolean;
}) {
  const r = t.requests;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photos = media.filter((m) => m.kind === 'PHOTO').length;
  const videos = media.filter((m) => m.kind === 'VIDEO').length;
  const canAdd = photos < MAX_REQUEST_PHOTOS || videos < MAX_REQUEST_VIDEOS;

  async function refresh() {
    const fresh = await api.get<OwnerRequest>(`/requests/${requestId}`);
    onChange?.(fresh.media);
  }

  async function add(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of files) {
        const form = new FormData();
        form.append('file', file);
        await api.upload(`/requests/${requestId}/media`, form);
      }
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      await refresh().catch(() => undefined);
      setBusy(false);
    }
  }

  async function remove(mediaId: string) {
    setBusy(true);
    try {
      await api.del(`/requests/${requestId}/media/${mediaId}`);
      await refresh();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <h2>{r.media}</h2>
      {editable && <p className="muted">{r.mediaHint}</p>}
      {media.length === 0 && !editable && <p className="muted">{t.common.none}</p>}
      <ul className="gallery">
        {media.map((m) => (
          <li key={m.id}>
            {m.kind === 'VIDEO' ? (
              <video src={m.url} controls preload="metadata" aria-label={r.video} />
            ) : (
              <a href={m.url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived private URLs */}
                <img src={m.thumbUrl ?? m.url} alt="" loading="lazy" width={m.width ?? undefined} height={m.height ?? undefined} />
              </a>
            )}
            {editable && (
              <button type="button" className="button small danger" disabled={busy} onClick={() => remove(m.id)}>
                {r.deleteMedia}
              </button>
            )}
          </li>
        ))}
      </ul>
      {editable && canAdd && (
        <label className="button">
          {busy ? r.uploading : `+ ${r.addMedia}`}
          <input className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" multiple disabled={busy} onChange={add} />
        </label>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
