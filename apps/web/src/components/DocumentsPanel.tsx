'use client';

import { useState, type FormEvent } from 'react';
import { DOCUMENT_MAX_BYTES, EXPIRING_DOCUMENT_TYPES } from '@alocamio/shared/constants';
import { documentExpiry, moroccoToday } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { VehicleDoc } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';

type DocType = keyof Dictionary['docTypes'];

/** Says when a document has ended or ends within 30 days; nothing otherwise. */
export function ExpiryBadge({ t, expiresOn }: { t: Dictionary; expiresOn: string | null }) {
  const state = documentExpiry(expiresOn, moroccoToday());
  return state && <span className={`badge ${state === 'expired' ? 'rejected' : 'pending'}`}>{t.documents[state]}</span>;
}

/**
 * Lists, uploads, opens and withdraws private documents under `basePath`
 * (e.g. /vehicles/:id/documents, /carrier/documents, /companies/:id/documents).
 */
export function DocumentsPanel({
  locale,
  t,
  basePath,
  types,
  editable = true,
}: {
  locale: Locale;
  t: Dictionary;
  basePath: string;
  types: readonly DocType[];
  editable?: boolean;
}) {
  const docs = useLoad<VehicleDoc[]>(basePath, locale);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState<DocType>(types[0]!);
  const mustExpire = (EXPIRING_DOCUMENT_TYPES as readonly string[]).includes(type);

  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const f = new FormData(formEl);
    const file = f.get('file');
    if (!(file instanceof File) || file.size === 0) return setMessage(t.errors.file_required);
    if (file.size > DOCUMENT_MAX_BYTES) return setMessage(t.errors.file_too_large);
    if (!f.get('expiresOn')) f.delete('expiresOn');
    setBusy(true);
    setMessage(null);
    try {
      await api.upload(basePath, f);
      formEl.reset();
      setType(types[0]!);
      await docs.reload();
    } catch (err) {
      setMessage(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  async function open(id: string) {
    try {
      const { url } = await api.get<{ url: string }>(`${basePath}/${id}/url`);
      window.location.assign(url); // attachment download; the link expires in minutes
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  async function remove(id: string) {
    try {
      await api.del(`${basePath}/${id}`);
      await docs.reload();
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  return (
    <section className="stack">
      <h2>{t.documents.title}</h2>
      <p className="muted">{t.documents.privacy}</p>
      {docs.error ? <p className="error">{errorMessage(t, docs.error)}</p> : null}
      {docs.data?.length === 0 && <p>{t.common.none}</p>}
      <ul className="list">
        {docs.data?.map((d) => (
          <li key={d.id} className="card row">
            <span>
              <strong>{t.docTypes[d.type as DocType] ?? d.type}</strong>
              {d.expiresOn && <span className="muted"> · {d.expiresOn}</span>}{' '}
              <ExpiryBadge t={t} expiresOn={d.expiresOn} />
            </span>
            <span className={`badge ${d.status.toLowerCase()}`}>{t.docStatus[d.status]}</span>
            <span className="row-actions">
              <button className="button small" type="button" onClick={() => open(d.id)}>
                {t.documents.open}
              </button>
              {d.status !== 'APPROVED' && editable && (
                <button className="button small danger" type="button" onClick={() => remove(d.id)}>
                  {t.documents.remove}
                </button>
              )}
            </span>
            {d.rejectionReason && <span className="error">{d.rejectionReason}</span>}
          </li>
        ))}
      </ul>

      {editable && (
        <form className="card form" onSubmit={upload}>
          <label>
            {t.documents.type}
            <select name="type" value={type} onChange={(e) => setType(e.target.value as DocType)}>
              {types.map((dt) => (
                <option key={dt} value={dt}>
                  {t.docTypes[dt]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t.documents.file}
            <input name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required />
          </label>
          <label>
            {t.documents.expiresOn} {!mustExpire && <small>{t.common.optional}</small>}
            <input name="expiresOn" type="date" required={mustExpire} />
            <small className="muted">{t.documents.reminder}</small>
          </label>
          <button className="button primary" type="submit" disabled={busy}>
            {busy ? t.form.working : t.documents.upload}
          </button>
        </form>
      )}
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
    </section>
  );
}
