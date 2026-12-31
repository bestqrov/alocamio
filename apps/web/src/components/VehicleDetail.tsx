'use client';

import Link from 'next/link';
import { useState } from 'react';
import { VEHICLE_DOCUMENT_TYPES } from '@alocamio/shared/constants';
import { canOfferMoving, vehicleDocumentPlan, vehicleMissing } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api, ApiError } from '@/lib/api';
import type { Vehicle } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { VehicleForm } from './VehicleForm';
import { DocumentsPanel } from './DocumentsPanel';

export function VehicleDetail({ locale, t, id }: { locale: Locale; t: Dictionary; id: string }) {
  const vehicle = useLoad<Vehicle>(`/vehicles/${id}`, locale);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (vehicle.error) {
    const notFound = vehicle.error instanceof ApiError && vehicle.error.status === 404;
    return <p className="error" role="alert">{notFound ? t.errors.not_found : errorMessage(t, vehicle.error)}</p>;
  }
  const v = vehicle.data;
  if (!v) return <p>{t.account.loading}</p>;
  const inactive = v.status === 'INACTIVE';

  async function deactivate() {
    if (!window.confirm(t.vehicles.deactivateConfirm)) return;
    try {
      vehicle.setData(await api.post<Vehicle>(`/vehicles/${id}/deactivate`));
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  async function offerMoving() {
    try {
      vehicle.setData(await api.patch<Vehicle>(`/vehicles/${id}`, { offersMoving: true }));
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  const plan = vehicleDocumentPlan(v);
  const hasTrailer = plan.some((d) => d.type === 'TRAILER_CARTE_GRISE');
  const missing = vehicleMissing(v);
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
        {(v.grossWeightKg || v.bodyType || v.trailerPlate) && (
          <p>
            {[
              v.grossWeightKg && `${t.vehicleMore.gross}: ${v.grossWeightKg}`,
              v.bodyType && `${t.vehicleMore.body}: ${t.vehicleMore.bodies[v.bodyType]}`,
              v.trailerPlate && `${t.vehicleMore.trailer}: ${v.trailerPlate}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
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
        {v.offersMoving && <p>🏠 {t.moving.offered}</p>}
        {!inactive && !v.offersMoving && canOfferMoving(v) && (
          <p className="stack">
            <span className="muted">{t.moving.offerHint}</span>
            <button className="button small" type="button" onClick={offerMoving}>
              🏠 {t.moving.offerNow}
            </button>
          </p>
        )}
        {!inactive && missing.box && <p className="error">{t.vehicles.missingBox}</p>}
        {!inactive && missing.body && <p className="error">{t.vehicles.missingBody}</p>}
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

      <section className="card">
        <h2>{t.vehicleMore.docsTitle}</h2>
        <ul>
          {plan.map((d) => (
            <li key={d.type}>
              {t.docTypes[d.type]} <small className="muted">({t.vehicleMore.needs[d.need]})</small>
            </li>
          ))}
        </ul>
      </section>
      <DocumentsPanel locale={locale} t={t} basePath={`/vehicles/${id}/documents`} types={VEHICLE_DOCUMENT_TYPES.filter((d) => hasTrailer || !d.startsWith('TRAILER_'))} editable={!inactive} />
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
