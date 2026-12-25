'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { DOCUMENT_MAX_BYTES, VEHICLE_DOCUMENT_TYPES } from '@alocamio/shared/constants';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api, ApiError } from '@/lib/api';
import type { Vehicle, VehicleDoc } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { VehicleForm } from './VehicleForm';

export function VehicleDetail({ locale, t, id }: { locale: Locale; t: Dictionary; id: string }) {
  const vehicle = useLoad<Vehicle>(`/vehicles/${id}`, locale);
  const docs = useLoad<VehicleDoc[]>(`/vehicles/${id}/documents`, locale);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (vehicle.error) {
    const notFound = vehicle.error instanceof ApiError && vehicle.error.status === 404;
    return <p className="error" role="alert">{notFound ? t.errors.not_found : errorMessage(t, vehicle.error)}</p>;
  }
  const v = vehicle.data;
  if (!v) return <p>{t.account.loading}</p>;
  const inactive = v.status === 'INACTIVE';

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
      await api.upload(`/vehicles/${id}/documents`, f);
      formEl.reset();
      await docs.reload();
    } catch (err) {
      setMessage(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  async function open(docId: string) {
    try {
      const { url } = await api.get<{ url: string }>(`/vehicles/${id}/documents/${docId}/url`);
      window.location.assign(url); // attachment download, link expires in minutes
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  async function remove(docId: string) {
    try {
      await api.del(`/vehicles/${id}/documents/${docId}`);
      await docs.reload();
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  async function deactivate() {
    if (!window.confirm(t.vehicles.deactivateConfirm)) return;
    try {
      vehicle.setData(await api.post<Vehicle>(`/vehicles/${id}/deactivate`));
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  const dims = [v.cargoLengthCm, v.cargoWidthCm, v.cargoHeightCm];

  return (
    <div className="stack">
      <Link href={`/${locale}/vehicles`}>← {t.common.back}</Link>
      <div className="card">
        <p className="big">
          {t.categories[v.category]} <span dir="ltr">{v.plateNumber}</span>
        </p>
        <p className={`badge ${v.status.toLowerCase()}`}>{t.vehicleStatus[v.status]}</p>
        {v.rejectionReason && (
          <p className="error">
            {t.vehicles.rejection}: {v.rejectionReason}
          </p>
        )}
        <p>
          {t.vehicles.maxWeight}: <strong>{v.maxWeightKg} kg</strong>
        </p>
        {dims.some((d) => d !== null) && (
          <p>
            {t.vehicles.dimensions}: <span dir="ltr">{dims.map((d) => d ?? '–').join(' × ')}</span>
          </p>
        )}
        {v.refrigerated && (
          <p>
            {t.vehicles.refrigerated}
            {v.minTempC !== null && v.maxTempC !== null && <span dir="ltr"> ({v.minTempC}°C … {v.maxTempC}°C)</span>}
          </p>
        )}
        {(v.make || v.model || v.year) && <p className="muted">{[v.make, v.model, v.year].filter(Boolean).join(' · ')}</p>}
        {!inactive && (
          <div className="row-actions">
            <button className="button" type="button" onClick={() => setEditing((x) => !x)}>
              {editing ? t.common.cancel : t.common.edit}
            </button>
            <button className="button danger" type="button" onClick={deactivate}>
              {t.vehicles.deactivate}
            </button>
          </div>
        )}
      </div>

      {editing && (
        <VehicleForm
          locale={locale}
          t={t}
          vehicle={v}
          onSaved={(saved) => {
            vehicle.setData(saved);
            setEditing(false);
          }}
        />
      )}

      <section className="stack">
        <h2>{t.documents.title}</h2>
        <p className="muted">{t.documents.privacy}</p>
        {docs.data?.length === 0 && <p>{t.common.none}</p>}
        <ul className="list">
          {docs.data?.map((d) => (
            <li key={d.id} className="card row">
              <span>
                <strong>{t.docTypes[d.type]}</strong>
                {d.expiresOn && <span className="muted"> · {d.expiresOn}</span>}
              </span>
              <span className={`badge ${d.status.toLowerCase()}`}>{t.docStatus[d.status]}</span>
              <span className="row-actions">
                <button className="button small" type="button" onClick={() => open(d.id)}>
                  {t.documents.open}
                </button>
                {d.status !== 'APPROVED' && !inactive && (
                  <button className="button small danger" type="button" onClick={() => remove(d.id)}>
                    {t.documents.remove}
                  </button>
                )}
              </span>
              {d.rejectionReason && <span className="error">{d.rejectionReason}</span>}
            </li>
          ))}
        </ul>

        {!inactive && (
          <form className="card form" onSubmit={upload}>
            <label>
              {t.documents.type}
              <select name="type" defaultValue="CARTE_GRISE">
                {VEHICLE_DOCUMENT_TYPES.map((dt) => (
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
              {t.documents.expiresOn} <small>{t.common.optional}</small>
              <input name="expiresOn" type="date" />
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
    </div>
  );
}
