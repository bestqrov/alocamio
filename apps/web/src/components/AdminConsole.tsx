'use client';

import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { REQUEST_STATUSES, RESET_CODE_MINUTES, SERVICE_TYPES } from '@alocamio/shared/constants';
import { formatMad } from '@alocamio/shared/rules';
import type { MeResponse } from '@alocamio/shared';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { ApiError, api } from '@/lib/api';
import type { AdminBookingRow, AdminDisputeRow, AdminStats, MessageReportDetail, MessageReportRow, Page, ServiceZone } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { ChatMessages } from './ChatMessages';
import { ExpiryBadge } from './DocumentsPanel';
import { cityLabel } from './RequestsList';
import { DisputeCard } from './BookingActions';
import { Icon, type IconName } from './Icon';

type Tab = 'overview' | 'verifications' | 'disputes' | 'reports' | 'bookings' | 'pricing' | 'services' | 'users' | 'audit';
const TABS: Tab[] = ['overview', 'verifications', 'disputes', 'reports', 'bookings', 'pricing', 'services', 'users', 'audit'];
const dateTime = (iso: string, locale: Locale) => new Date(iso).toLocaleString(locale === 'ar' ? 'ar-MA' : 'fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const num = (n: number, locale: Locale) => n.toLocaleString(locale === 'ar' ? 'ar-MA' : 'fr-FR');

/** Status is never color alone: dot + icon-free text label. */
type Tone = 'good' | 'warning' | 'critical' | 'neutral' | 'info';
const Pill = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`pill ${tone}`}>
    <span className="dot" aria-hidden="true" />
    {children}
  </span>
);

const REQUEST_TONE: Partial<Record<string, Tone>> = {
  COMPLETED: 'good',
  DISPUTED: 'critical',
  CANCELLED: 'neutral',
  EXPIRED: 'neutral',
  IN_TRANSIT: 'info',
  BOOKED: 'info',
};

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
  const props = { locale, t, isAdmin, go: setTab };
  const a = t.admin;
  const other: Locale = locale === 'ar' ? 'fr' : 'ar';

  return (
    <div className="admin">
      <aside className="admin-nav">
        <div className="admin-brand">
          <span className="admin-logo">
            <Icon name="truck" size={22} />
          </span>
          <span>
            <strong>ALO CAMIO</strong>
            <small>{a.console}</small>
          </span>
        </div>
        <Link className="admin-lang-m" href={`/${other}/admin`} hrefLang={other} lang={other}>
          {t.nav.otherLocale}
        </Link>
        <nav role="tablist" aria-label={a.title}>
          {TABS.map((x) => (
            <button key={x} role="tab" aria-selected={tab === x} className={`admin-tab${tab === x ? ' active' : ''}`} type="button" onClick={() => setTab(x)}>
              <Icon name={x} />
              <span>{a.tabs[x]}</span>
            </button>
          ))}
        </nav>
        <div className="admin-me">
          <span className="avatar" aria-hidden="true">
            {me.fullName.trim().charAt(0).toUpperCase()}
          </span>
          <span>
            <strong>{me.fullName}</strong>
            <small>{isAdmin ? a.roleAdmin : a.roleSupport}</small>
          </span>
        </div>
        <div className="admin-nav-foot">
          <Link className="admin-back" href={`/${locale}`}>
            <Icon name="home" size={18} />
            {a.backToSite}
          </Link>
          <Link className="admin-back" href={`/${other}/admin`} hrefLang={other} lang={other}>
            <Icon name="globe" size={18} />
            {t.nav.otherLocale}
          </Link>
        </div>
      </aside>

      <section className="admin-main">
        <header className="admin-head">
          <div>
            <small className="eyebrow">{a.title}</small>
            <h1>{a.tabs[tab]}</h1>
          </div>
        </header>
        {!me.mfaEnabled && (
          <p className="admin-alert">
            <Icon name="lock" />
            <span>
              {t.security.requiredForAdmin} <Link href={`/${locale}/account`}>{t.security.start}</Link>
            </span>
          </p>
        )}
        {tab === 'overview' && <Overview {...props} />}
        {tab === 'verifications' && <Verifications {...props} />}
        {tab === 'disputes' && <Disputes {...props} />}
        {tab === 'reports' && <Reports {...props} />}
        {tab === 'bookings' && <Bookings {...props} />}
        {tab === 'pricing' && <Pricing {...props} />}
        {tab === 'services' && <Services {...props} />}
        {tab === 'users' && <Users {...props} />}
        {tab === 'audit' && <Audit {...props} />}
      </section>
    </div>
  );
}

interface TabProps {
  locale: Locale;
  t: Dictionary;
  isAdmin: boolean;
  go: (tab: Tab) => void;
}

function Pager({ t, page, data, setPage }: { t: Dictionary; page: number; data: Page<unknown> | null; setPage: (n: number) => void }) {
  if (!data || data.total <= data.pageSize) return null;
  return (
    <div className="pager">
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

const Empty = ({ t }: { t: Dictionary }) => <p className="empty">{t.admin.empty}</p>;

/* ---------- Overview ---------- */

const Kpi = ({ icon, label, value, extra }: { icon: IconName; label: string; value: ReactNode; extra?: ReactNode }) => (
  <div className="kpi">
    <span className="kpi-icon">
      <Icon name={icon} />
    </span>
    <div className="kpi-body">
      <small>{label}</small>
      <strong>{value}</strong>
      {extra}
    </div>
  </div>
);

/** One series, one hue: horizontal bars sorted by size, each labelled with its value. */
function BarList({ rows, locale, t }: { rows: { key: string; label: string; value: number }[]; locale: Locale; t: Dictionary }) {
  const sorted = [...rows].filter((r) => r.value > 0).sort((x, y) => y.value - x.value);
  if (!sorted.length) return <p className="empty">{t.admin.noData}</p>;
  const max = sorted[0]?.value ?? 1;
  return (
    <ul className="barlist">
      {sorted.map((r) => (
        <li key={r.key} title={`${r.label}: ${num(r.value, locale)}`}>
          <span className="bl-label">{r.label}</span>
          <span className="bl-value">{num(r.value, locale)}</span>
          <span className="bl-track" aria-hidden="true">
            <span className="bl-fill" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Overview({ locale, t, go }: TabProps) {
  const a = t.admin;
  const { data: s, error } = useLoad<AdminStats>('/admin/stats', locale);
  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  if (!s) return <div className="kpis skeleton" aria-busy="true" />;
  const sum = (r: Record<string, number>) => Object.values(r).reduce((x, y) => x + y, 0);
  const pct = s.pilot.publishedRequests ? Math.round((s.pilot.withOffer / s.pilot.publishedRequests) * 100) : 0;
  const openDisputes = s.disputes.OPEN ?? 0;
  const pv = s.pendingVerifications;
  const pendingTotal = pv.carriers + pv.companies + pv.vehicles + pv.vehicleDocuments + pv.accountDocuments;
  const pendingRows: { icon: IconName; label: string; value: number }[] = [
    { icon: 'user', label: a.carriers, value: pv.carriers },
    { icon: 'building', label: a.companies, value: pv.companies },
    { icon: 'truck', label: a.vehicles, value: pv.vehicles },
    { icon: 'doc', label: `${a.vehicles} · ${a.documents}`, value: pv.vehicleDocuments },
    { icon: 'doc', label: a.accountDocuments, value: pv.accountDocuments },
  ];

  return (
    <div className="admin-stack">
      <div className="kpis">
        <Kpi icon="users" label={a.users} value={num(s.users.total, locale)} />
        <Kpi icon="requests" label={a.requests} value={num(sum(s.requests), locale)} />
        <Kpi icon="offers" label={a.offers} value={num(sum(s.offers), locale)} />
        <Kpi icon="bookings" label={a.bookings} value={num(s.bookings.total, locale)} />
        <Kpi icon="completed" label={a.completed} value={num(s.bookings.completed, locale)} />
        <Kpi
          icon="disputes"
          label={a.disputesOpen}
          value={num(openDisputes, locale)}
          extra={openDisputes > 0 ? <Pill tone="critical">{a.actionNeeded}</Pill> : null}
        />
      </div>

      <div className="admin-grid">
        <section className="panel">
          <h2>{a.pilot}</h2>
          <div className="meter">
            <div className="meter-head">
              <span>{a.offerRate}</span>
              <strong>{num(pct, locale)}%</strong>
            </div>
            <div className="meter-track" role="img" aria-label={`${a.offerRate}: ${pct}%`}>
              <span className="meter-fill" style={{ width: `${pct}%` }} />
            </div>
            <small className="muted">
              {a.ofPublished.replace('{a}', num(s.pilot.withOffer, locale)).replace('{b}', num(s.pilot.publishedRequests, locale))}
            </small>
          </div>
          <div className="mini-stats">
            <div>
              <Icon name="clock" />
              <span>
                <small>{a.avgFirstOffer}</small>
                <strong>{s.pilot.avgHoursToFirstOffer == null ? '—' : a.hours.replace('{n}', String(s.pilot.avgHoursToFirstOffer))}</strong>
              </span>
            </div>
            <div>
              <Icon name="coins" />
              <span>
                <small>{a.completedValue}</small>
                <strong>{formatMad(s.bookings.completedValueCentimes, locale)}</strong>
              </span>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>{a.pending}</h2>
            {pendingTotal > 0 ? <Pill tone="warning">{a.actionNeeded}</Pill> : <Pill tone="good">{a.upToDate}</Pill>}
          </div>
          <ul className="queue">
            {pendingRows.map((r) => (
              <li key={r.label}>
                <Icon name={r.icon} size={18} />
                <span>{r.label}</span>
                <strong className={r.value > 0 ? 'count hot' : 'count'}>{num(r.value, locale)}</strong>
              </li>
            ))}
          </ul>
          {pendingTotal > 0 && (
            <button className="button small primary" type="button" onClick={() => go('verifications')}>
              {a.review}
            </button>
          )}
        </section>

        <section className="panel">
          <h2>{a.requestsByStatus}</h2>
          <BarList
            locale={locale}
            t={t}
            rows={Object.entries(s.requests).map(([k, v]) => ({ key: k, label: t.requestStatus[k as keyof Dictionary['requestStatus']] ?? k, value: v }))}
          />
        </section>

        <section className="panel">
          <h2>{a.payments}</h2>
          <BarList
            locale={locale}
            t={t}
            rows={Object.entries(s.payments).map(([k, v]) => ({
              key: k,
              label: t.bookings.paymentStatus[k as keyof Dictionary['bookings']['paymentStatus']] ?? k,
              value: v,
            }))}
          />
        </section>
      </div>
    </div>
  );
}

/* ---------- Verifications ---------- */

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
        <Icon name="check" size={16} />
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
  grossWeightKg: number | null;
  trailerPlate: string | null;
  status: string;
  bodyType: keyof Dictionary['vehicleMore']['bodies'] | null;
  cargoLengthCm: number | null;
  cargoWidthCm: number | null;
  cargoHeightCm: number | null;
  documents: { id: string; type: keyof Dictionary['docTypes']; status: string; expiresOn: string | null }[];
}
interface AccountDocRow {
  id: string;
  type: keyof Dictionary['docTypes'];
  expiresOn: string | null;
  status: string;
  userId: string | null;
  companyId: string | null;
}

const PanelTitle = ({ icon, title, count }: { icon: IconName; title: string; count: number }) => (
  <div className="panel-head">
    <h2>
      <Icon name={icon} /> {title}
    </h2>
    <span className={count > 0 ? 'count hot' : 'count'}>{count}</span>
  </div>
);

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
    <div className="admin-stack">
      {view}
      <div className="admin-grid">
        <section className="panel">
          <PanelTitle icon="doc" title={a.accountDocuments} count={docs.data?.total ?? 0} />
          {docs.data?.items.length ? (
            <ul className="rows">
              {docs.data.items.map((d) => (
                <li key={d.id}>
                  <span className="row-main">
                    <strong>{t.docTypes[d.type]}</strong>{' '}
                    <ExpiryBadge t={t} expiresOn={d.expiresOn?.slice(0, 10) ?? null} />
                    <small className="muted">{d.userId ? a.carriers : a.companies}</small>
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
          ) : (
            <Empty t={t} />
          )}
        </section>

        <section className="panel">
          <PanelTitle icon="user" title={a.carriers} count={carriers.data?.total ?? 0} />
          {carriers.data?.items.length ? (
            <ul className="rows">
              {carriers.data.items.map((c) => (
                <li key={c.userId}>
                  <span className="row-main">
                    <strong>{c.displayName ?? c.user.fullName}</strong>
                    <small className="muted">
                      {c.baseCity ?? '—'} · <span dir="ltr">{c.user.phone}</span>
                    </small>
                  </span>
                  <Decision t={t} busy={busy} onDecide={(body) => run(() => api.post(`/admin/carriers/${c.userId}/review`, body))} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty t={t} />
          )}
        </section>

        <section className="panel">
          <PanelTitle icon="building" title={a.companies} count={companies.data?.total ?? 0} />
          {companies.data?.items.length ? (
            <ul className="rows">
              {companies.data.items.map((c) => (
                <li key={c.id}>
                  <span className="row-main">
                    <strong>{c.legalName}</strong>
                    <small className="muted">
                      {c.city} {c.ice && `· ICE ${c.ice}`}
                    </small>
                  </span>
                  <Decision t={t} busy={busy} onDecide={(body) => run(() => api.post(`/admin/companies/${c.id}/review`, body))} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty t={t} />
          )}
        </section>

        <section className="panel">
          <PanelTitle icon="truck" title={a.vehicles} count={vehicles.data?.total ?? 0} />
          {vehicles.data?.items.length ? (
            <ul className="rows">
              {vehicles.data.items.map((v) => (
                <li key={v.id} className="rows-group">
                  <div className="rows-line">
                    <span className="row-main">
                      <strong dir="ltr">{v.plateNumber}</strong>
                      <small className="muted">
                        {t.categories[v.category]} · {v.maxWeightKg} {t.requests.kg}
                        {v.grossWeightKg && ` · ${t.vehicleMore.gross}: ${v.grossWeightKg}`}
                        {v.trailerPlate && ` · ${t.vehicleMore.trailer}: ${v.trailerPlate}`}
                        {v.bodyType && ` · ${t.vehicleMore.bodies[v.bodyType]}`}
                        {v.cargoLengthCm && ' · '}
                        {v.cargoLengthCm && <span dir="ltr">{[v.cargoLengthCm, v.cargoWidthCm, v.cargoHeightCm].map((x) => x ?? '–').join(' × ')} cm</span>}
                      </small>
                    </span>
                    <Decision t={t} busy={busy} onDecide={(body) => run(() => api.post(`/admin/vehicles/${v.id}/review`, body))} />
                  </div>
                  {v.documents
                    .filter((d) => d.status === 'PENDING')
                    .map((d) => (
                      <div key={d.id} className="rows-line sub">
                        <small>
                          <Icon name="doc" size={16} /> {t.docTypes[d.type]} <ExpiryBadge t={t} expiresOn={d.expiresOn?.slice(0, 10) ?? null} />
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
          ) : (
            <Empty t={t} />
          )}
        </section>
      </div>
    </div>
  );
}

/* ---------- Disputes ---------- */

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
    <div className="admin-stack">
      <div className="toolbar">
        <label>
          {a.status}
          <select value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(1); }}>
            <option value="OPEN">{t.disputes.status.OPEN}</option>
            <option value="RESOLVED">{t.disputes.status.RESOLVED}</option>
            <option value="">{a.all}</option>
          </select>
        </label>
      </div>
      {list.data && !list.data.items.length && <Empty t={t} />}
      <ul className="admin-stack plain">
        {list.data?.items.map((d) => (
          <li key={d.id} className="panel">
            <div className="panel-head">
              <button className="link strong" type="button" onClick={() => setSelected(selected === d.id ? null : d.id)}>
                {cityLabel(d.route.from, locale)} → {cityLabel(d.route.to, locale)} · {t.disputes.reasons[d.reason]}
              </button>
              <Pill tone={d.status === 'OPEN' ? 'critical' : 'good'}>{t.disputes.status[d.status]}</Pill>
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
                    className="form resolve"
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

/* ---------- Bookings ---------- */

function Bookings({ locale, t }: TabProps) {
  const a = t.admin;
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data } = useLoad<Page<AdminBookingRow>>(`/admin/bookings?page=${page}&pageSize=20${status ? `&status=${status}` : ''}`, locale);
  return (
    <div className="admin-stack">
      <div className="toolbar">
        <label>
          {a.status}
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">{a.all}</option>
            {REQUEST_STATUSES.filter((s) => !['DRAFT', 'PUBLISHED', 'OFFERS_RECEIVED', 'NEGOTIATING'].includes(s)).map((s) => (
              <option key={s} value={s}>
                {t.requestStatus[s]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="panel flush">
        {data && !data.items.length ? (
          <Empty t={t} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{a.route}</th>
                  <th>{a.status}</th>
                  <th>{a.price}</th>
                  <th>{a.payment}</th>
                  <th>{a.parties}</th>
                  <th>{a.when}</th>
                </tr>
              </thead>
              <tbody>
                {data?.items.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <Link href={`/${locale}/bookings/${b.id}`}>
                        {cityLabel(b.route.from, locale)} → {cityLabel(b.route.to, locale)}
                      </Link>
                    </td>
                    <td>
                      <Pill tone={REQUEST_TONE[b.status] ?? 'neutral'}>{t.requestStatus[b.status]}</Pill>
                    </td>
                    <td className="num">{formatMad(b.agreedPriceCentimes, locale)}</td>
                    <td>{t.bookings.paymentStatus[b.paymentStatus]}</td>
                    <td>
                      {b.customer} ↔ {b.carrier}
                    </td>
                    <td>
                      <small className="muted">{dateTime(b.createdAt, locale)}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Pager t={t} page={page} data={data} setPage={setPage} />
    </div>
  );
}

/* ---------- Pricing ---------- */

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
  if (!isAdmin) return <p className="empty">{a.forbidden}</p>;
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
    <div className="admin-stack">
      <p className="admin-info">{a.noMarketPrices}</p>
      <div className="admin-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>{a.pricingActive}</h2>
            {active ? <Pill tone="good">{a.version.replace('{n}', String(active.version))}</Pill> : <Pill tone="warning">{a.pricingNone}</Pill>}
          </div>
          {active && (
            <button className="button small danger" type="button" disabled={busy} onClick={() => run(() => api.post('/admin/pricing-rules/deactivate'))}>
              {a.deactivate}
            </button>
          )}
          {data && data.length > 0 && (
            <ul className="rows">
              {data.map((r) => (
                <li key={r.id}>
                  <span className="row-main">
                    <strong>{a.version.replace('{n}', String(r.version))}</strong>
                    <small className="muted">
                      {r.notes && `${r.notes} · `}
                      {dateTime(r.createdAt, locale)}
                    </small>
                  </span>
                  {r.active ? (
                    <Pill tone="good">{a.active}</Pill>
                  ) : (
                    <button className="button small" type="button" disabled={busy} onClick={() => run(() => api.post(`/admin/pricing-rules/${r.id}/activate`))}>
                      {a.activate}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <form className="panel form" onSubmit={create}>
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
      </div>
      {view}
    </div>
  );
}

/* ---------- Services per city ---------- */

function Services({ locale, t, isAdmin }: TabProps) {
  const s = t.servicesAdmin;
  const { data, error, reload } = useLoad<ServiceZone[]>(isAdmin ? '/admin/services' : null, locale);
  const { run, busy, view } = useAction(t, reload);
  if (!isAdmin) return <p className="empty">{t.admin.forbidden}</p>;
  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  return (
    <div className="admin-stack">
      <p className="admin-info">{s.intro}</p>
      {view}
      <section className="panel">
        <ul className="rows">
          {data?.map((z) => (
            <li key={z.zone} className="rows-group">
              <strong>{z.cities.map((c) => cityLabel(c, locale)).join(locale === 'ar' ? '، ' : ', ')}</strong>
              {SERVICE_TYPES.map((service) => {
                const open = z.services.includes(service);
                return (
                  <label key={service} className="rows-line sub">
                    <small>{t.services.names[service]}</small>
                    <span className="row-actions">
                      <Pill tone={open ? 'good' : 'neutral'}>{open ? s.open : s.closed}</Pill>
                      <input type="checkbox" checked={open} disabled={busy} onChange={() => void run(() => api.put('/admin/services', { zone: z.zone, service, enabled: !open }))} />
                    </span>
                  </label>
                );
              })}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/* ---------- Reported conversations ---------- */

function Reports({ locale, t }: TabProps) {
  const r = t.reports;
  const [open, setOpen] = useState(true);
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<MessageReportDetail | null>(null);
  const { data, reload } = useLoad<Page<MessageReportRow>>(`/admin/message-reports?open=${open}&page=${page}&pageSize=20`, locale);
  const { run, busy, view } = useAction(t, reload);
  return (
    <div className="admin-stack">
      <div className="toolbar">
        <label>
          {t.admin.status}
          <select value={String(open)} onChange={(e) => { setOpen(e.target.value === 'true'); setPage(1); setDetail(null); }}>
            <option value="true">{r.open}</option>
            <option value="false">{r.closed}</option>
          </select>
        </label>
        <small className="muted">{r.logged}</small>
      </div>
      {view}
      {data && !data.items.length && <Empty t={t} />}
      <ul className="admin-stack plain">
        {data?.items.map((x) => (
          <li key={x.id} className="panel">
            <div className="panel-head">
              <strong>{t.chat.reasons[x.reason]}</strong>
              <Pill tone={x.resolvedAt ? 'good' : 'critical'}>{x.resolvedAt ? r.closed : r.open}</Pill>
            </div>
            <small className="muted">
              {r.by.replace('{name}', x.reporter).replace('{side}', r.sides[x.side])} · {dateTime(x.createdAt, locale)}
            </small>
            {x.note && <p dir="auto">{x.note}</p>}
            {x.resolutionNote && <p className="muted">{x.resolutionNote}</p>}
            {detail?.id !== x.id ? (
              <button className="button small" type="button" disabled={busy} onClick={() => run(async () => setDetail(await api.get<MessageReportDetail>(`/admin/message-reports/${x.id}`)))}>
                {r.read}
              </button>
            ) : (
              <>
                <ChatMessages locale={locale} t={t} items={detail.messages} audioPath={(m) => `/admin/message-reports/${x.id}/messages/${m.id}/audio`} who={(m) => `${m.sender} · ${r.sides[m.side]}`} />
                {!x.resolvedAt && (
                  <form
                    className="form resolve"
                    onSubmit={(e: FormEvent<HTMLFormElement>) => {
                      e.preventDefault();
                      const note = String(new FormData(e.currentTarget).get('note') ?? '');
                      void run(() => api.post(`/admin/message-reports/${x.id}/resolve`, { note }));
                    }}
                  >
                    <label>
                      {r.note}
                      <textarea name="note" required minLength={3} maxLength={500} />
                    </label>
                    <button className="button primary" type="submit" disabled={busy}>
                      {r.resolve}
                    </button>
                  </form>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      <Pager t={t} page={page} data={data} setPage={setPage} />
    </div>
  );
}

/* ---------- Password recovery ---------- */

interface ResetRow {
  userId: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  requestedAt: string;
  codeExpiresAt: string | null;
}

/** People who asked for a new password: call the number on the account, then read out the code. */
function PasswordResets({ locale, t }: { locale: Locale; t: Dictionary }) {
  const p = t.password;
  const { data, reload } = useLoad<{ items: ResetRow[] }>('/admin/password-resets', locale);
  const [code, setCode] = useState<{ userId: string; value: string } | null>(null);
  const { run, busy, view } = useAction(t, reload);
  if (!data?.items.length) return null;
  const issue = (userId: string) =>
    run(async () => {
      const { code: value } = await api.post<{ code: string }>(`/admin/users/${userId}/password-reset`);
      setCode({ userId, value });
    });
  return (
    <section className="panel">
      <h2>{p.adminTitle}</h2>
      <p className="muted">{p.adminHint}</p>
      {view}
      <ul className="admin-stack plain">
        {data.items.map((r) => (
          <li key={r.userId} className="area">
            <strong>{r.fullName}</strong>
            {r.phone ? (
              <a href={`tel:${r.phone}`} dir="ltr">
                📞 {r.phone}
              </a>
            ) : (
              <span dir="ltr">{r.email}</span>
            )}
            <small className="muted">{dateTime(r.requestedAt, locale)}</small>
            {code?.userId === r.userId ? (
              <p role="status">
                {p.issued.replace('{n}', String(RESET_CODE_MINUTES))}
                <br />
                <span className="reset-code" dir="ltr">
                  {code.value.slice(0, 4)} {code.value.slice(4)}
                </span>
              </p>
            ) : (
              <>
                {r.codeExpiresAt && <Pill tone="info">{p.issuedAlready}</Pill>}
                <button className="button small" type="button" disabled={busy} onClick={() => issue(r.userId)}>
                  {p.issue}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- Users ---------- */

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
  if (!isAdmin) return <p className="empty">{a.forbidden}</p>;
  return (
    <div className="admin-stack">
      <PasswordResets locale={locale} t={t} />
      <div className="toolbar">
        <label>
          {a.status}
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">{a.all}</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="SUSPENDED">SUSPENDED</option>
          </select>
        </label>
      </div>
      {view}
      <div className="panel flush">
        {data && !data.items.length ? (
          <Empty t={t} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{a.name}</th>
                  <th>{a.contact}</th>
                  <th>{a.roles}</th>
                  <th>{a.status}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data?.items.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <span className="who">
                        <span className="avatar sm" aria-hidden="true">
                          {u.fullName.trim().charAt(0).toUpperCase()}
                        </span>
                        <strong>{u.fullName}</strong>
                      </span>
                    </td>
                    <td dir="ltr" className="start">
                      {u.phone ?? u.email}
                    </td>
                    <td>
                      <span className="role-tags">
                        {u.roles.map((r) => (
                          <span key={r} className="role-tag">
                            {r}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td>
                      <Pill tone={u.status === 'ACTIVE' ? 'good' : 'critical'}>{u.status}</Pill>
                    </td>
                    <td>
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Pager t={t} page={page} data={data} setPage={setPage} />
    </div>
  );
}

/* ---------- Audit ---------- */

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
  if (!isAdmin) return <p className="empty">{a.forbidden}</p>;
  return (
    <div className="admin-stack">
      <div className="toolbar">
        <label>
          {a.action}
          <input value={action} onChange={(e) => { setAction(e.target.value.trim()); setPage(1); }} placeholder="booking.completed" dir="ltr" />
        </label>
      </div>
      <div className="panel flush">
        <div className="table-wrap">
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
                    <small className="muted">{dateTime(r.createdAt, locale)}</small>
                  </td>
                  <td dir="ltr" className="start">
                    <code className="code">{r.action}</code>
                  </td>
                  <td dir="ltr" className="start mono">
                    {r.actorId?.slice(0, 8) ?? '—'}
                  </td>
                  <td dir="ltr" className="start mono">
                    {r.entityType} {r.entityId?.slice(0, 8)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data && !data.items.length && <Empty t={t} />}
      </div>
      <Pager t={t} page={page} data={data} setPage={setPage} />
    </div>
  );
}
