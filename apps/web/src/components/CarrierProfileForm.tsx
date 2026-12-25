'use client';

import { useState, type FormEvent } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api, ApiError } from '@/lib/api';
import type { CarrierProfile } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { DocumentsPanel } from './DocumentsPanel';
import { CARRIER_DOCUMENT_TYPES } from '@alocamio/shared/constants';

export function CarrierProfileForm({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { data, error, loading, setData } = useLoad<CarrierProfile>('/carrier/profile', locale);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 404 = no profile yet: show an empty form.
  const missing = error instanceof ApiError && error.status === 404;
  if (error && !missing) return <p className="error" role="alert">{errorMessage(t, error)}</p>;
  if (loading) return <p>{t.account.loading}</p>;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const whatsapp = String(f.get('whatsappPhone') ?? '').trim();
    setBusy(true);
    try {
      const saved = await api.put<CarrierProfile>('/carrier/profile', {
        displayName: String(f.get('displayName') ?? ''),
        baseCity: String(f.get('baseCity') ?? ''),
        bio: String(f.get('bio') ?? ''),
        whatsappPhone: whatsapp || null,
      });
      setData(saved);
      setStatus(t.common.saved);
    } catch (err) {
      setStatus(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <form className="form" onSubmit={save}>
        {data && (
          <p className={`badge ${data.status.toLowerCase()}`}>
            {t.carrier.status}: {t.verification[data.status]}
          </p>
        )}
        {data?.rejectionReason && <p className="error">{data.rejectionReason}</p>}
        <label>
          {t.carrier.baseCity}
          <input name="baseCity" defaultValue={data?.baseCity ?? ''} required maxLength={80} />
        </label>
        <label>
          {t.carrier.displayName} <small>{t.common.optional}</small>
          <input name="displayName" defaultValue={data?.displayName ?? ''} maxLength={80} />
        </label>
        <label>
          {t.carrier.whatsapp} <small>{t.common.optional}</small>
          <input name="whatsappPhone" type="tel" inputMode="tel" dir="ltr" defaultValue={data?.whatsappPhone ?? ''} placeholder={t.form.phoneHint} />
          <small>{t.carrier.whatsappHint}</small>
        </label>
        <label>
          {t.carrier.bio} <small>{t.common.optional}</small>
          <textarea name="bio" defaultValue={data?.bio ?? ''} maxLength={500} rows={3} />
        </label>
        {status && <p role="status">{status}</p>}
        <button className="button primary" type="submit" disabled={busy}>
          {busy ? t.form.working : t.common.save}
        </button>
      </form>
      {data && <DocumentsPanel locale={locale} t={t} basePath="/carrier/documents" types={CARRIER_DOCUMENT_TYPES} />}
    </div>
  );
}
