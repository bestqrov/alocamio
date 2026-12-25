'use client';

import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { REQUEST_STATUSES } from '@alocamio/shared/constants';
import { formatMad } from '@alocamio/shared/rules';
import type { MeResponse } from '@alocamio/shared';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { ApiError, api } from '@/lib/api';
import type { AdminBookingRow, AdminDisputeRow, AdminStats, Page } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { cityLabel } from './RequestsList';
import { DisputeCard } from './BookingActions';

type Tab = 'overview' | 'verifications' | 'disputes' | 'bookings' | 'pricing' | 'users' | 'audit';
const TABS: Tab[] = ['overview', 'verifications', 'disputes', 'bookings', 'pricing', 'users', 'audit'];
const dateTime = (iso: string, locale: Locale) => new Date(iso).toLocaleString(locale === 'ar' ? 'ar-MA' : 'fr-FR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Admin console (spec §12). Every action is checked and audited by the API; this screen only calls it.
 * Support staff can read most tabs; decisions (verification, disputes, pricing, suspensions) are admin-only server-side.
 */
export function AdminConsole({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { data: me, error } = useLoad<MeResponse>('/auth/me', locale);
  const [tab, setTab] = useState<Tab>('overview');
  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  if (!me) return <p>{t.account.loading}</p>;
  if (!me.roles.includes('ADMIN') && !me.roles.includes('SUPPORT')) return <p className="error">{t.admin.forbidden}</p>;
  const isAdmin = me.roles.includes('ADMIN');
  const props = { locale, t, isAdmin };

  return (
    <div className="stack">
      {!me.mfaEnabled && (
        <p className="notice">
          🔐 {t.security.requiredForAdmin} <Link href={`/${locale}/account`}>{t.security.start}</Link>
        </p>
      )}
      <nav className="tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x} role="tab" aria-selected={tab === x} className={`tab${tab === x ? ' active' : ''}`} type="button" onClick={() => setTab(x)}>
            {t.admin.tabs[x]}
          </button>
        ))}
      </nav>
      {tab === 'overview' && <Overview {...props} />}
      {tab === 'verifications' && <Verifications {...props} />}
      {tab === 'disputes' && <Disputes {...props} />}
      {tab === 'bookings' && <Bookings {...props} />}
      {tab === 'pricing' && <Pricing {...props} />}
      {tab === 'users' && <Users {...props} />}
      {tab === 'audit' && <Audit {...props} />}
    </div>
  );
}

interface TabProps {
  locale: Locale;
  t: Dictionary;
  isAdmin: boolean;
}

function Pager({ t, page, data, setPage }: { t: Dictionary; page: number; data: Page<unknown> | null; setPage: (n: number) => void }) {
  if (!data || data.total <= data.pageSize) return null;
  return (
    <div className="row-actions">
      <button className="button small" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
        {t.admin.previous}
      </button>
      <small className="muted">
        {page} / {Math.ceil(data.total / data.pageSize)}
      </small>
      <button className="button small" type="button" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>
        {t.admin.next}
      </button>
    </div>
  );
}

function useAction(t: Dictionary, after: () => unknown) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await after();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 403 && err.code !== 'mfa_required' ? t.admin.forbidden : errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const view = error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
  return { run, busy, view };
}

const Stat = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="stat card">
    <small className="muted">{label}</small>
    <strong>{value}</strong>
  </div>
);

function Overview({ locale, t }: TabProps) {
  const a = t.admin;
  const { data: s, error } = useLoad<AdminStats>('/admin/stats', locale);
  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  if (!s) return <p>{t.account.loading}</p>;
  const sum = (r: Record<string, number>) => Object.values(r).reduce((x, y) => x + y, 0);
  const pct = s.pilot.publishedRequests ? Math.round((s.pilot.withOffer / s.pilot.publishedRequests) * 100) : 0;
  return (
    <div className="stack">
      <div className="stats">
        <Stat label={a.users} value={s.users.total} />
        <Stat label={a.requests} value={sum(s.requests)} />
        <Stat label={a.offers} value={sum(s.offers)} />
        <Stat label={a.bookings} value={s.bookings.total} />
        <Stat label={a.completed} value={s.bookings.completed} />
        <Stat label={a.disputesOpen} value={s.disputes.OPEN ?? 0} />
      </div>
      <section className="card">
        <h2>{a.pilot}</h2>
        <p>
          {a.withOffer}: {s.pilot.withOffer} / {s.pilot.publishedRequests} ({pct}%)
        </p>
        <p>
          {a.avgFirstOffer}: {s.pilot.avgHoursToFirstOffer == null ? '—' : a.hours.replace('{n}', String(s.pilot.avgHoursToFirstOffer))}
        </p>
        <p>
          {a.completedValue}: {formatMad(s.bookings.completedValueCentimes, locale)}
        </p>
      </section>
      <section className="card">
        <h2>{a.requests}</h2>
        <ul className="inline-list">
          {Object.entries(s.requests).map(([k, v]) => (
            <li key={k}>
              {t.requestStatus[k as keyof Dictionary['requestStatus']] ?? k}: <strong>{v}</strong>
            </li>
          ))}
        </ul>
        <h2>{a.payments}</h2>
        <ul className="inline-list">
          {Object.entries(s.payments).map(([k, v]) => (
            <li key={k}>
              {t.bookings.paymentStatus[k as keyof Dictionary['bookings']['paymentStatus']] ?? k}: <strong>{v}</strong>
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>{a.pending}</h2>
        <ul className="inline-list">
          <li>
            {a.carriers}: <strong>{s.pendingVerifications.carriers}</strong>
          </li>
          <li>
            {a.companies}: <strong>{s.pendingVerifications.companies}</strong>
          </li>
          <li>
            {a.vehicles}: <strong>{s.pendingVerifications.vehicles}</strong> ({s.pendingVerifications.vehicleDocuments} docs)
          </li>
          <li>
            {a.accountDocuments}: <strong>{s.pendingVerifications.accountDocuments}</strong>
          </li>
        </ul>
      </section>
    </div>
  );
}

/** Approve, or reject with a reason. */
function Decision({ t, onDecide, busy }: { t: Dictionary; onDecide: (body: { decision: 'approve' } | { decision: 'reject'; reason: string }) => void; busy: boolean }) {
  const [rejecting, setRejecting] = useState(false);
  if (rejecting)
    return (
      <form
        className="form inline"
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          onDecide({ decision: 'reject', reason: String(new FormData(e.currentTarget).get('reason') ?? '') });
        }}
      >
        <input name="reason" required minLength={3} maxLength={500} placeholder={t.admin.rejectReason} />
        <button className="button small danger" type="submit" disabled={busy}>
          {t.admin.reject}
        </button>
        <button className="button small" type="button" onClick={() => setRejecting(false)}>
          {t.common.cancel}
        </button>
      </form>
    );
  return (
    <span className="row-actions">
      <button className="button small primary" type="button" disabled={busy} onClick={() => onDecide({ decision: 'approve' })}>
        {t.admin.approve}
      </button>
      <button className="button small danger" type="button" disabled={busy} onClick={() => setRejecting(true)}>
        {t.admin.reject}
      </button>
    </span>
  );
}

interface CarrierRow {
  userId: string;
  displayName: string | null;
  baseCity: string | null;
  status: string;
  user: { fullName: string; phone: string | null };
}
interface CompanyRow {
  id: string;
  legalName: string;
  city: string;
  ice: string | null;
  status: string;
}
interface VehicleRow {
  id: string;
  plateNumber: string;
  category: keyof Dictionary['categories'];
  maxWeightKg: number;
  status: string;
  documents: { id: string; type: string; status: string }[];
}
interface AccountDocRow {
  id: string;
  type: string;
  status: string;
  userId: string | null;
  companyId: string | null;
}

function Verifications({ locale, t }: TabProps) {
  const a = t.admin;
  const carriers = useLoad<Page<CarrierRow>>('/admin/carriers?status=PENDING&pageSize=50', locale);
  const companies = useLoad<Page<CompanyRow>>('/admin/companies?status=PENDING&pageSize=50', locale);
  const vehicles = useLoad<Page<VehicleRow>>('/admin/vehicles?status=PENDING_VERIFICATION&pageSize=50', locale);
  const docs = useLoad<Page<AccountDocRow>>('/admin/account-documents?status=PENDING&pageSize=50', locale);
  const { run, busy, view } = useAction(t, () => Promise.all([carriers.reload(), companies.reload(), vehicles.reload(), docs.reload()]));
  const open = (path: string) =>
    run(async () => {
      const { url } = await api.get<{ url: string }>(path);
      window.open(url, '_blank', 'noopener,noreferrer');
    });

  return (
    <div className="stack">
      {view}
      <section className="card">
        <h2>
          {a.accountDocuments} ({docs.data?.total ?? 0})
        </h2>
        <ul className="list">
          {docs.data?.items.map((d) => (
            <li key={d.id} className="row">
              <span>
                {d.type} · {d.userId ? 'user' : 'company'}
              </span>
              <span className="row-actions">
                <button className="button small" type="button" onClick={() => open(`/admin/account-documents/${d.id}/url`)}>
                  {a.viewDocument}
                </button>
                <Decision t={t} busy={busy} onDecide={(body) => run(() => api.post(`/admin/account-documents/${d.id}/review`, body))} />
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>
          {a.carriers} ({carriers.data?.total ?? 0})
        </h2>
        <ul className="list">
          {carriers.data?.items.map((c) => (
            <li key={c.userId} className="row">
              <span>
                {c.displayName ?? c.user.fullName} · {c.baseCity ?? '—'} · <span dir="ltr">{c.user.phone}</span>
              </span>
              <Decision t={t} busy={busy} onDecide={(body) => run(() => api.post(`/admin/carriers/${c.userId}/review`, body))} />
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>
          {a.companies} ({companies.data?.total ?? 0})
        </h2>
        <ul className="list">
          {companies.data?.items.map((c) => (
            <li key={c.id} className="row">
              <span>
                {c.legalName} · {c.city} {c.ice && `· ICE ${c.ice}`}
              </span>
              <Decision t={t} busy={busy} onDecide={(body) => run(() => api.post(`/admin/companies/${c.id}/review`, body))} />
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>
          {a.vehicles} ({vehicles.data?.total ?? 0})
        </h2>
        <ul className="list">
          {vehicles.data?.items.map((v) => (
            <li key={v.id} className="stack">
              <div className="row">
                <span>
                  {t.categories[v.category]} · {v.plateNumber} · {v.maxWeightKg} {t.requests.kg}
                </span>
                <Decision t={t} busy={busy} onDecide={(body) => run(() => api.post(`/admin/vehicles/${v.id}/review`, body))} />
              </div>
              {v.documents
                .filter((d) => d.status === 'PENDING')
                .map((d) => (
                  <div key={d.id} className="row sub">
                    <small>
                      {d.type} · {d.status}
                    </small>
                    <span className="row-actions">
                      <button className="button small" type="button" onClick={() => open(`/vehicles/${v.id}/documents/${d.id}/url`)}>
                        {a.viewDocument}
                      </button>
                      <Decision t={t} busy={busy} onDecide={(body) => run(() => api.post(`/admin/documents/${d.id}/review`, body))} />
                    </span>
                  </div>
                ))}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Disputes({ locale, t, isAdmin }: TabProps) {
  const a = t.admin;
  const [status, setStatus] = useState<'OPEN' | 'RESOLVED' | ''>('OPEN');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const list = useLoad<Page<AdminDisputeRow>>(`/admin/disputes?page=${page}&pageSize=20${status ? `&status=${status}` : ''}`, locale);
  const { run, busy, view } = useAction(t, () => {
    setVersion((v) => v + 1);
    return list.reload();
  });

  return (
    <div className="stack">
      <label>
        {a.status}
        <select value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(1); }}>
          <option value="OPEN">{t.disputes.status.OPEN}</option>
          <option value="RESOLVED">{t.disputes.status.RESOLVED}</option>
          <option value="">{a.all}</option>
        </select>
      </label>
      <ul className="list">
        {list.data?.items.map((d) => (
          <li key={d.id} className="card stack">
            <div className="row">
              <button className="link" type="button" onClick={() => setSelected(selected === d.id ? null : d.id)}>
                {cityLabel(d.route.from, locale)} → {cityLabel(d.route.to, locale)} · {t.disputes.reasons[d.reason]}
              </button>
              <span className={`badge ${d.status.toLowerCase()}`}>{t.disputes.status[d.status]}</span>
            </div>
            <small className="muted">
              {t.disputes.openedBy[d.openedBySide]} · {dateTime(d.createdAt, locale)} · {formatMad(d.agreedPriceCentimes, locale)} ·{' '}
              <Link href={`/${locale}/bookings/${d.bookingId}`}>{t.bookings.detail}</Link>
            </small>
            {selected === d.id && (
              <>
                <DisputeCard key={`${d.id}-${version}`} locale={locale} t={t} id={d.id} canAdd={false} />
                {isAdmin && d.status === 'OPEN' && (
                  <form
                    className="form"
                    onSubmit={(e: FormEvent<HTMLFormElement>) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void run(() => api.post(`/admin/disputes/${d.id}/resolve`, { outcome: String(f.get('outcome')), note: String(f.get('note') ?? '') }));
                    }}
                  >
                    <h3>{a.resolve}</h3>
                    <label>
                      {a.outcome}
                      <select name="outcome" required>
                        <option value="COMPLETED">{t.disputes.outcome.COMPLETED}</option>
                        <option value="CANCELLED">{t.disputes.outcome.CANCELLED}</option>
                      </select>
                    </label>
                    <label>
                      {a.note}
                      <textarea name="note" required minLength={3} maxLength={2000} />
                    </label>
                    <button className="button primary" type="submit" disabled={busy}>
                      {a.resolve}
                    </button>
                  </form>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {view}
      <Pager t={t} page={page} data={list.data} setPage={setPage} />
    </div>
  );
}

function Bookings({ locale, t }: TabProps) {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data } = useLoad<Page<AdminBookingRow>>(`/admin/bookings?page=${page}&pageSize=20${status ? `&status=${status}` : ''}`, locale);
  return (
    <div className="stack">
      <label>
        {t.admin.status}
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{t.admin.all}</option>
          {REQUEST_STATUSES.filter((s) => !['DRAFT', 'PUBLISHED', 'OFFERS_RECEIVED', 'NEGOTIATING'].includes(s)).map((s) => (
            <option key={s} value={s}>
              {t.requestStatus[s]}
            </option>
          ))}
        </select>
      </label>
      <table className="table">
        <tbody>
          {data?.items.map((b) => (
            <tr key={b.id}>
              <td>
                <Link href={`/${locale}/bookings/${b.id}`}>
                  {cityLabel(b.route.from, locale)} → {cityLabel(b.route.to, locale)}
                </Link>
              </td>
              <td>{t.requestStatus[b.status]}</td>
              <td>{formatMad(b.agreedPriceCentimes, locale)}</td>
              <td>{t.bookings.paymentStatus[b.paymentStatus]}</td>
              <td>
                {b.customer} ↔ {b.carrier}
              </td>
              <td>
                <small>{dateTime(b.createdAt, locale)}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager t={t} page={page} data={data} setPage={setPage} />
    </div>
  );
}

interface RuleSet {
  id: string;
  version: number;
  active: boolean;
  notes: string | null;
  config: unknown;
  createdAt: string;
}

function Pricing({ locale, t, isAdmin }: TabProps) {
  const a = t.admin;
  const { data, error, reload } = useLoad<RuleSet[]>(isAdmin ? '/admin/pricing-rules' : null, locale);
  const { run, busy, view } = useAction(t, reload);
  const [parseError, setParseError] = useState<string | null>(null);
  if (!isAdmin) return <p className="muted">{a.forbidden}</p>;
  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  const active = data?.find((r) => r.active);
  const latest = data?.[0];

  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    let config: unknown;
    try {
      config = JSON.parse(String(f.get('config') ?? ''));
      setParseError(null);
    } catch {
      setParseError('JSON');
      return;
    }
    void run(() => api.post('/admin/pricing-rules', { config, notes: String(f.get('notes') ?? '') || undefined }));
  }

  return (
    <div className="stack">
      <p className="muted">{a.noMarketPrices}</p>
      <section className="card">
        <h2>{a.pricingActive}</h2>
        {active ? <p>{a.version.replace('{n}', String(active.version))}</p> : <p className="muted">{a.pricingNone}</p>}
        {active && (
          <button className="button small danger" type="button" disabled={busy} onClick={() => run(() => api.post('/admin/pricing-rules/deactivate'))}>
            {a.deactivate}
          </button>
        )}
      </section>
      <ul className="list">
        {data?.map((r) => (
          <li key={r.id} className="card row">
            <span>
              {a.version.replace('{n}', String(r.version))} {r.notes && `· ${r.notes}`} · <small>{dateTime(r.createdAt, locale)}</small>
            </span>
            {!r.active && (
              <button className="button small" type="button" disabled={busy} onClick={() => run(() => api.post(`/admin/pricing-rules/${r.id}/activate`))}>
                {a.activate}
              </button>
            )}
          </li>
        ))}
      </ul>
      <form className="card form" onSubmit={create}>
        <h2>{a.pricingNew}</h2>
        <textarea name="config" rows={14} dir="ltr" className="mono" required defaultValue={latest ? JSON.stringify(latest.config, null, 2) : ''} />
        <label>
          {t.requests.notes} <small>{t.common.optional}</small>
          <input name="notes" maxLength={500} />
        </label>
        {parseError && <p className="error">JSON</p>}
        <button className="button primary" type="submit" disabled={busy}>
          {a.pricingCreate}
        </button>
      </form>
      {view}
    </div>
  );
}

function Users({ locale, t, isAdmin }: TabProps) {
  const a = t.admin;
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [suspending, setSuspending] = useState<string | null>(null);
  const { data, reload } = useLoad<Page<MeResponse>>(isAdmin ? `/admin/users?page=${page}&pageSize=30${status ? `&status=${status}` : ''}` : null, locale);
  const { run, busy, view } = useAction(t, async () => {
    setSuspending(null);
    await reload();
  });
  if (!isAdmin) return <p className="muted">{a.forbidden}</p>;
  return (
    <div className="stack">
      <label>
        {a.status}
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{a.all}</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="SUSPENDED">SUSPENDED</option>
        </select>
      </label>
      {view}
      <ul className="list">
        {data?.items.map((u) => (
          <li key={u.id} className="card stack">
            <div className="row">
              <span>
                <strong>{u.fullName}</strong> · <span dir="ltr">{u.phone ?? u.email}</span> · {u.roles.join(', ')}
              </span>
              <span className={`badge ${u.status.toLowerCase()}`}>{u.status}</span>
            </div>
            {u.status === 'ACTIVE' && suspending !== u.id && !u.roles.includes('ADMIN') && (
              <button className="button small danger" type="button" onClick={() => setSuspending(u.id)}>
                {a.suspend}
              </button>
            )}
            {u.status === 'SUSPENDED' && (
              <button className="button small" type="button" disabled={busy} onClick={() => run(() => api.post(`/admin/users/${u.id}/reactivate`))}>
                {a.reactivate}
              </button>
            )}
            {suspending === u.id && (
              <form
                className="form inline"
                onSubmit={(e: FormEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  void run(() => api.post(`/admin/users/${u.id}/suspend`, { reason: String(new FormData(e.currentTarget).get('reason') ?? '') }));
                }}
              >
                <input name="reason" required minLength={3} maxLength={500} placeholder={a.suspendReason} />
                <button className="button small danger" type="submit" disabled={busy}>
                  {a.suspend}
                </button>
                <button className="button small" type="button" onClick={() => setSuspending(null)}>
                  {t.common.cancel}
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <Pager t={t} page={page} data={data} setPage={setPage} />
    </div>
  );
}

interface AuditRow {
  id: string;
  action: string;
  actorId: string | null;
  entityType: string | null;
  entityId: string | null;
  createdAt: string;
}

function Audit({ locale, t, isAdmin }: TabProps) {
  const a = t.admin;
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const { data } = useLoad<Page<AuditRow>>(isAdmin ? `/admin/audit-logs?page=${page}&pageSize=50${action ? `&action=${encodeURIComponent(action)}` : ''}` : null, locale);
  if (!isAdmin) return <p className="muted">{a.forbidden}</p>;
  return (
    <div className="stack">
      <label>
        {a.action}
        <input value={action} onChange={(e) => { setAction(e.target.value.trim()); setPage(1); }} placeholder="booking.completed" dir="ltr" />
      </label>
      <table className="table">
        <thead>
          <tr>
            <th>{a.when}</th>
            <th>{a.action}</th>
            <th>{a.actor}</th>
            <th>{a.entity}</th>
          </tr>
        </thead>
        <tbody>
          {data?.items.map((r) => (
            <tr key={r.id}>
              <td>
                <small>{dateTime(r.createdAt, locale)}</small>
              </td>
              <td dir="ltr">{r.action}</td>
              <td dir="ltr">
                <small>{r.actorId?.slice(0, 8) ?? '—'}</small>
              </td>
              <td dir="ltr">
                <small>
                  {r.entityType} {r.entityId?.slice(0, 8)}
                </small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager t={t} page={page} data={data} setPage={setPage} />
    </div>
  );
}
