'use client';

import { useState, type FormEvent } from 'react';
import { DISPUTE_REASONS, PAYMENT_METHODS, CANCELLABLE_BOOKING_STATUSES, ACTIVE_BOOKING_STATUSES } from '@alocamio/shared/constants';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { BookingView, DisputeView } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';

const when = (iso: string, locale: Locale) => new Date(iso).toLocaleString(locale === 'ar' ? 'ar-MA' : 'fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

export function Timeline({ locale, t, b }: { locale: Locale; t: Dictionary; b: BookingView }) {
  return (
    <section className="card">
      <h2>{t.delivery.timeline}</h2>
      <ol className="timeline">
        {b.timeline.map((e, i) => (
          <li key={i}>
            <strong>{t.requestStatus[e.to]}</strong> <small className="muted">· {t.delivery.by[e.by]} · {when(e.at, locale)}</small>
            {e.reason && <p className="muted">{e.reason}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** What this participant may do now. The API enforces the same rules; buttons only reflect them. */
export function BookingActions({ locale, t, b, onChange }: { locale: Locale; t: Dictionary; b: BookingView; onChange: () => void }) {
  const d = t.delivery;
  const status = b.request.status;
  const carrierSide = b.as === 'carrier' || b.as === 'driver';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<'cancel' | 'deliver' | 'dispute' | null>(null);

  async function run(path: string, body: unknown = {}) {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/bookings/${b.id}/${path}`, body);
      setForm(null);
      onChange();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  const submit = (path: string, build: (f: FormData) => unknown) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void run(path, build(new FormData(e.currentTarget)));
  };

  const canCancel = (b.as === 'customer' || b.as === 'carrier') && (CANCELLABLE_BOOKING_STATUSES as readonly string[]).includes(status);
  const canDispute = (b.as === 'customer' || b.as === 'carrier') && (ACTIVE_BOOKING_STATUSES as readonly string[]).includes(status);
  const canReportPayment = carrierSide && b.paymentStatus === 'PENDING' && ['IN_TRANSIT', 'DELIVERED_PENDING_CONFIRMATION', 'COMPLETED', 'DISPUTED'].includes(status);

  return (
    <section className="card stack">
      <h2>{d.title}</h2>
      {b.as === 'driver' && <p className="muted">{d.driverNote}</p>}
      {b.cancelledAt && (
        <p className="error">
          {b.cancelledBy && d.cancelledBy.replace('{who}', d.by[b.cancelledBy])} — {b.cancelReason}
        </p>
      )}
      {b.deliveryNote && <p className="muted">📝 {b.deliveryNote}</p>}
      {b.paymentMethod && <p className="muted">{d.paymentDeclared.replace('{method}', d.paymentMethod[b.paymentMethod])}</p>}
      {status === 'DELIVERED_PENDING_CONFIRMATION' && carrierSide && <p className="muted">{d.waitingConfirmation}</p>}

      <div className="row-actions">
        {carrierSide && status === 'BOOKED' && (
          <button className="button primary" type="button" disabled={busy} onClick={() => run('start-pickup')}>
            🚚 {d.startPickup}
          </button>
        )}
        {carrierSide && status === 'PICKUP_PENDING' && (
          <button className="button primary" type="button" disabled={busy} onClick={() => run('picked-up')}>
            📦 {d.pickedUp}
          </button>
        )}
        {carrierSide && status === 'IN_TRANSIT' && form !== 'deliver' && (
          <button className="button primary" type="button" disabled={busy} onClick={() => setForm('deliver')}>
            ✅ {d.delivered}
          </button>
        )}
        {b.as === 'customer' && status === 'DELIVERED_PENDING_CONFIRMATION' && (
          <button className="button primary" type="button" disabled={busy} onClick={() => run('confirm-receipt', { confirmed: true })}>
            ✅ {d.confirmReceipt}
          </button>
        )}
        {canReportPayment &&
          PAYMENT_METHODS.map((m) => (
            <button key={m} className="button small" type="button" disabled={busy} onClick={() => run('payment', { method: m })}>
              💵 {d.reportPayment}: {d.paymentMethod[m]}
            </button>
          ))}
        {canCancel && form !== 'cancel' && (
          <button className="button danger" type="button" onClick={() => setForm('cancel')}>
            {d.cancel}
          </button>
        )}
        {canDispute && form !== 'dispute' && (
          <button className="button" type="button" onClick={() => setForm('dispute')}>
            ⚠ {t.disputes.open}
          </button>
        )}
      </div>
      {b.as === 'customer' && status === 'DELIVERED_PENDING_CONFIRMATION' && <p className="muted"><small>{d.confirmReceiptHint}</small></p>}

      {form === 'deliver' && (
        <form className="form" onSubmit={submit('delivered', (f) => ({ note: String(f.get('note') ?? '') }))}>
          <label>
            {d.deliveryNote}
            <input name="note" maxLength={500} />
          </label>
          <div className="row-actions">
            <button className="button primary" type="submit" disabled={busy}>
              {d.delivered}
            </button>
            <button className="button" type="button" onClick={() => setForm(null)}>
              {t.common.cancel}
            </button>
          </div>
        </form>
      )}
      {form === 'cancel' && (
        <form className="form" onSubmit={submit('cancel', (f) => ({ reason: String(f.get('reason') ?? '') }))}>
          <p className="muted"><small>{d.cancelHint}</small></p>
          <label>
            {d.cancelReason}
            <textarea name="reason" required minLength={3} maxLength={500} />
          </label>
          <div className="row-actions">
            <button className="button danger" type="submit" disabled={busy}>
              {d.cancel}
            </button>
            <button className="button" type="button" onClick={() => setForm(null)}>
              {t.common.cancel}
            </button>
          </div>
        </form>
      )}
      {form === 'dispute' && (
        <form className="form" onSubmit={submit('disputes', (f) => ({ reason: String(f.get('reason')), description: String(f.get('description') ?? '') }))}>
          <p className="muted"><small>{t.disputes.hint}</small></p>
          <label>
            {t.disputes.reason}
            <select name="reason" required>
              {DISPUTE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t.disputes.reasons[r]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t.disputes.description}
            <textarea name="description" required minLength={10} maxLength={2000} rows={4} />
          </label>
          <div className="row-actions">
            <button className="button primary" type="submit" disabled={busy}>
              {t.disputes.send}
            </button>
            <button className="button" type="button" onClick={() => setForm(null)}>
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

export function DisputeCard({ locale, t, id, canAdd }: { locale: Locale; t: Dictionary; id: string; canAdd: boolean }) {
  const { data: d, reload } = useLoad<DisputeView>(`/disputes/${id}`, locale);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!d) return null;

  async function upload(file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    setBusy(true);
    setError(null);
    try {
      await api.upload(`/disputes/${id}/photos`, form);
      await reload();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <div className="row">
        <strong>⚠ {t.disputes.reasons[d.reason]}</strong>
        <span className={`badge ${d.status.toLowerCase()}`}>{t.disputes.status[d.status]}</span>
      </div>
      <p className="muted">
        {t.disputes.openedBy[d.openedBySide]} · {when(d.createdAt, locale)}
      </p>
      <p>{d.description}</p>
      {d.attachments.length > 0 && (
        <div className="gallery">
          {d.attachments.map((a) => (
            <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.url} alt={t.disputes.photos} width={120} height={90} />
            </a>
          ))}
        </div>
      )}
      {d.status === 'OPEN' && canAdd && (
        <label className="button small">
          📷 {t.disputes.addPhoto}
          <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={(e) => void upload(e.target.files?.[0])} />
        </label>
      )}
      {d.status === 'RESOLVED' && d.outcome && (
        <p>
          <strong>{t.disputes.resolution}:</strong> {t.disputes.outcome[d.outcome as 'COMPLETED' | 'CANCELLED']} — {d.resolutionNote}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function ReviewPanel({ t, b, onChange }: { t: Dictionary; b: BookingView; onChange: () => void }) {
  const d = t.delivery;
  const [rating, setRating] = useState(0);
  const [error, setError] = useState<string | null>(null);
  if (b.request.status !== 'COMPLETED' || (b.as !== 'customer' && b.as !== 'carrier')) return null;
  const mine = b.as === 'customer' ? b.reviews.byCustomer : b.reviews.byCarrier;
  const theirs = b.as === 'customer' ? b.reviews.byCarrier : b.reviews.byCustomer;

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const comment = String(new FormData(e.currentTarget).get('comment') ?? '');
    try {
      await api.post(`/bookings/${b.id}/review`, { rating, comment });
      onChange();
    } catch (err) {
      setError(errorMessage(t, err));
    }
  }

  return (
    <section className="card stack">
      <h2>{d.reviewTitle}</h2>
      {mine ? (
        <p>
          {d.yourReview}: {'★'.repeat(mine.rating)}
          {'☆'.repeat(5 - mine.rating)} {mine.comment && `— ${mine.comment}`}
        </p>
      ) : (
        <form className="form" onSubmit={send}>
          <fieldset className="stars">
            <legend>{b.as === 'customer' ? d.rateCarrier : d.rateCustomer}</legend>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" className={`star${n <= rating ? ' on' : ''}`} aria-pressed={n <= rating} aria-label={d.stars.replace('{n}', String(n))} onClick={() => setRating(n)}>
                ★
              </button>
            ))}
          </fieldset>
          <label>
            {d.comment}
            <textarea name="comment" maxLength={500} rows={2} />
          </label>
          <button className="button primary" type="submit" disabled={rating === 0}>
            {d.sendReview}
          </button>
        </form>
      )}
      {theirs && (
        <p className="muted">
          {d.theirReview}: {'★'.repeat(theirs.rating)}
          {'☆'.repeat(5 - theirs.rating)} {theirs.comment && `— ${theirs.comment}`}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
