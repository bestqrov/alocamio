'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import { clearDraft } from '@/lib/request-draft';
import { whatsappLink } from '@alocamio/shared/voice';
import type { Fit, Moving, OwnerRequest, RequestItem, RequestView } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { MovingSummary } from './MovingForm';
import { MediaGallery } from './MediaGallery';
import { cityLabel } from './RequestsList';
import { OffersPanel } from './OffersPanel';
import { CarrierOfferPanel } from './CarrierOfferPanel';
import { EstimateCard } from './EstimateCard';
import { RequestMatches } from './MatchesPanel';

const CANCELLABLE = ['DRAFT', 'PUBLISHED', 'OFFERS_RECEIVED', 'NEGOTIATING'];

export function ItemsTable({ t, items }: { t: Dictionary; items: RequestItem[] }) {
  const r = t.requests;
  return (
    <ul className="list">
      {items.map((i) => (
        <li key={i.position} className="card">
          <strong>
            {i.quantity} × {t.units[i.quantityUnit]} — {i.description}
          </strong>
          <span className="muted">{t.cargoCategories[i.category]}</span>
          <span>
            {i.weightKg} {r.kg}
            {i.weightIsEstimate && <small className="muted"> ({r.estimate})</small>}
            {i.lengthCm && i.widthCm && i.heightCm && (
              <>
                {' '}
                · {i.lengthCm}×{i.widthCm}×{i.heightCm} cm{i.dimensionsAreEstimate && <small className="muted"> ({r.estimate})</small>}
              </>
            )}
          </span>
          <span className="row-actions">
            {i.fragile && <span className="badge pending">{r.fragile}</span>}
            {i.requiresRefrigeration && (
              <span className="badge pending">
                ❄ {r.requiresRefrigeration}
                {(i.minTempC != null || i.maxTempC != null) && ` ${i.minTempC ?? '…'}°C → ${i.maxTempC ?? '…'}°C`}
              </span>
            )}
          </span>
          {i.specialHandling && <span className="muted">{i.specialHandling}</span>}
        </li>
      ))}
    </ul>
  );
}

/** A move shows its own card; its cargo line would add nothing. */
export function Cargo({ t, items, moving }: { t: Dictionary; items: RequestItem[]; moving: Moving | null }) {
  const others = moving ? items.filter((i) => i.category !== 'MOVING') : items;
  return (
    <>
      {moving && <MovingSummary t={t} moving={moving} heavy={items.find((i) => i.category === 'MOVING')?.specialHandling} />}
      {others.length > 0 && <ItemsTable t={t} items={others} />}
    </>
  );
}

export function FitList({ t, fits }: { t: Dictionary; fits: Fit[] }) {
  return (
    <ul className="list">
      {fits.map((f) => (
        <li key={f.vehicleId}>
          <strong>
            {t.jobs.fitsWith} {t.categories[f.category]} {f.plateNumber}
          </strong>{' '}
          <span className="muted">
            · {t.jobs.load} {f.loadPercent}% · {f.notes.map((n) => t.fitNotes[n]).join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function RequestDetail({ locale, t, id }: { locale: Locale; t: Dictionary; id: string }) {
  const router = useRouter();
  const r = t.requests;
  const { data, error, setData, reload } = useLoad<RequestView>(`/requests/${id}`, locale);
  const [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (error)
    return (
      <p className="error" role="alert">
        {errorMessage(t, error)}
      </p>
    );
  if (!data) return <p>{t.account.loading}</p>;

  async function cancel(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get('reason') ?? '');
    try {
      const updated = await api.post<OwnerRequest>(`/requests/${id}/cancel`, { reason });
      setData({ ...updated, view: 'owner' });
      setCancelling(false);
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  async function remove() {
    try {
      await api.del(`/requests/${id}`);
      clearDraft(window.localStorage);
      router.push(`/${locale}/requests`);
    } catch (err) {
      setMessage(errorMessage(t, err));
    }
  }

  const owner = data.view === 'owner' ? data : null;
  /** User-initiated share of the summary and link (no phone number): the user picks the contact in WhatsApp. */
  const share = () => {
    const text = t.share.requestText
      .replace('{from}', cityLabel(data.pickupCity, locale))
      .replace('{to}', cityLabel(data.dropoffCity, locale))
      .replace('{date}', data.pickupDate ?? '')
      .replace('{url}', window.location.href);
    window.open(whatsappLink(null, text), '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="stack">
      <section className="card">
        <p className="big">
          {cityLabel(data.pickupCity, locale)} → {cityLabel(data.dropoffCity, locale)}
        </p>
        <span className={`badge ${data.status.toLowerCase()}`}>{t.requestStatus[data.status]}</span>
        <p>
          📅 {data.pickupDate ?? '—'}
          {data.pickupTimeFrom && ` · ${data.pickupTimeFrom}–${data.pickupTimeTo ?? ''}`}
          {data.flexibleDays > 0 && ` · ${r.flexible.replace('{n}', String(data.flexibleDays))}`}
        </p>
        {data.serviceType && <p className="muted">{t.services.names[data.serviceType]}</p>}
        {data.distanceKm != null && (
          <p className="muted">
            {r.distance}: ~{data.distanceKm} {r.km}
          </p>
        )}
        <p>
          {r.totalWeight}: <strong>{data.moving && '~'}{data.totalWeightKg} {r.kg}</strong>
        </p>
        {data.preferredVehicleCategory && (
          <p className="muted">
            {r.preferredVehicle}: {t.categories[data.preferredVehicleCategory]}
          </p>
        )}
        {(data.needsLoading || data.needsUnloading) && (
          <p className="muted">
            {[data.needsLoading && r.needsLoading, data.needsUnloading && r.needsUnloading].filter(Boolean).join(' · ')}
            {data.loadingBy && ` — ${t.loadingBy[data.loadingBy]}`}
          </p>
        )}
        {owner && (owner.pickupAddress || owner.dropoffAddress) && (
          <p className="muted">
            {owner.pickupAddress} {owner.dropoffAddress && `→ ${owner.dropoffAddress}`}
          </p>
        )}
        {data.notes && <p>{data.notes}</p>}
        {owner?.cancelReason && (
          <p className="error">
            {r.cancelReason}: {owner.cancelReason}
          </p>
        )}
      </section>

      <EstimateCard locale={locale} t={t} estimate={data.estimate} />
      {owner && CANCELLABLE.includes(owner.status) && owner.status !== 'DRAFT' && <RequestMatches locale={locale} t={t} requestId={owner.id} />}

      {data.view === 'carrier' && (
        <section className="card">
          <FitList t={t} fits={data.fits} />
          <p className="muted">{t.jobs.privacyNote}</p>
        </section>
      )}

      <h2>{r.items}</h2>
      <Cargo t={t} items={data.items} moving={data.moving} />
      <MediaGallery t={t} requestId={data.id} media={data.media} />

      {data.view === 'carrier' && <CarrierOfferPanel locale={locale} t={t} requestId={data.id} fits={data.fits} />}
      {owner && owner.status !== 'DRAFT' && <OffersPanel locale={locale} t={t} requestId={owner.id} status={owner.status} onChanged={() => void reload()} />}

      {owner && (
        <div className="row-actions">
          {owner.status === 'DRAFT' && (
            <>
              <Link className="button primary" href={`/${locale}/requests/${id}/edit`}>
                {r.edit}
              </Link>
              <button type="button" className="button danger" onClick={remove}>
                {r.deleteDraft}
              </button>
            </>
          )}
          {owner.status !== 'DRAFT' && CANCELLABLE.includes(owner.status) && (
            <button type="button" className="button" onClick={share}>
              💬 {t.share.whatsapp}
            </button>
          )}
          {owner.status !== 'DRAFT' && CANCELLABLE.includes(owner.status) && !cancelling && (
            <button type="button" className="button danger" onClick={() => setCancelling(true)}>
              {r.cancelRequest}
            </button>
          )}
        </div>
      )}
      {cancelling && (
        <form className="card form" onSubmit={cancel}>
          <label>
            {r.cancelReason}
            <textarea name="reason" required minLength={3} maxLength={500} />
          </label>
          <div className="row-actions">
            <button className="button danger" type="submit">
              {r.confirmCancel}
            </button>
            <button className="button" type="button" onClick={() => setCancelling(false)}>
              {t.common.back}
            </button>
          </div>
        </form>
      )}
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
