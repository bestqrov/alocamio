'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { MeResponse } from '@alocamio/shared';
import { whatsappLink } from '@alocamio/shared/voice';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import { disablePush } from '@/lib/push';
import { clearDraft } from '@/lib/request-draft';
import { useLoad } from '@/lib/use-load';
import type { Unread } from '@/lib/types';
import { errorMessage } from './errors';
import { Icon, type IconName } from './Icon';
import { ChangePassword } from './PasswordForms';
import { SecurityPanel } from './SecurityPanel';

type Desc = keyof Dictionary['account']['desc'];
interface Tile {
  key: Desc;
  href: string;
  icon: IconName;
  title: string;
  badge?: ReactNode;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0] ?? '?';
  const last = parts.length > 1 ? parts[parts.length - 1] : undefined;
  return (last ? first.charAt(0) + last.charAt(0) : first.slice(0, 2)).toUpperCase();
}

export function AccountView({ locale, t }: { locale: Locale; t: Dictionary }) {
  const router = useRouter();
  const { data: me, error, setData } = useLoad<MeResponse>('/auth/me', locale);
  const { data: unread } = useLoad<{ unread: number }>('/notifications/unread-count', locale);
  const { data: chats } = useLoad<Unread>('/conversations/unread', locale);
  const [status, setStatus] = useState<string | null>(null);
  const a = t.account;
  const other: Locale = locale === 'ar' ? 'fr' : 'ar';

  async function logout() {
    // While still signed in, and never in the way of signing out.
    await disablePush().catch(() => undefined);
    await api.post('/auth/logout').catch(() => undefined);
    clearDraft(window.localStorage);
    router.replace(`/${locale}/login`);
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const nextLocale = form.get('locale') === 'fr' ? 'fr' : 'ar';
    try {
      const updated = await api.patch<MeResponse>('/me', { fullName: String(form.get('fullName') ?? ''), locale: nextLocale });
      setData(updated);
      setStatus(t.common.saved);
      if (nextLocale !== locale) router.replace(`/${nextLocale}/account`);
    } catch (err) {
      setStatus(errorMessage(t, err));
    }
  }

  const nav = (
    <nav className="acct-nav" aria-label={a.title}>
      <Link href={`/${locale}`} className="l-brand">
        <span className="l-logo" aria-hidden="true">
          <Icon name="truck" size={22} />
        </span>
        ALO CAMIO
      </Link>
      <div className="acct-nav-links">
        <Link href={`/${locale}`}>{a.home}</Link>
        <Link href={`/${other}/account`} hrefLang={other} lang={other}>
          {t.nav.otherLocale}
        </Link>
        {me && (
          <button type="button" className="acct-logout" onClick={logout} aria-label={a.logout}>
            <Icon name="logout" size={18} />
            <span>{a.logout}</span>
          </button>
        )}
      </div>
    </nav>
  );

  if (error || !me) {
    return (
      <div className="acct">
        <header className="acct-hero">
          <div className="l-wrap">{nav}</div>
        </header>
        <div className="l-wrap acct-body">
          {error ? (
            <p className="error" role="alert">
              {errorMessage(t, error)}
            </p>
          ) : (
            <p className="muted">{a.loading}</p>
          )}
        </div>
      </div>
    );
  }

  const isCarrier = me.roles.includes('CARRIER');
  const isCustomer = me.roles.includes('CUSTOMER');
  const isStaff = me.roles.includes('ADMIN') || me.roles.includes('SUPPORT');
  const seesJobs = isCarrier || me.roles.includes('COMPANY');
  const unreadCount = unread?.unread ?? 0;

  const tiles: Tile[] = [];
  if (isCustomer) tiles.push({ key: 'requests', href: '/requests', icon: 'requests', title: t.requests.title });
  if (seesJobs) {
    tiles.push({ key: 'jobs', href: '/jobs', icon: 'search', title: t.jobs.title });
    tiles.push({ key: 'trips', href: '/trips', icon: 'route', title: t.trips.title });
    tiles.push({ key: 'offers', href: '/offers', icon: 'offers', title: t.offers.title });
  }
  tiles.push({
    key: 'messages',
    href: '/messages',
    icon: 'chat',
    title: t.chat.title,
    badge: chats?.total ? <span className="acct-badge">{t.chat.unread.replace('{n}', String(chats.total))}</span> : undefined,
  });
  tiles.push({
    key: 'notifications',
    href: '/notifications',
    icon: 'bell',
    title: t.notifications.title,
    badge: unreadCount > 0 ? <span className="acct-badge">{a.unreadN.replace('{n}', String(unreadCount))}</span> : undefined,
  });
  tiles.push({ key: 'bookings', href: '/bookings', icon: 'bookings', title: t.bookings.title });
  if (isStaff) tiles.push({ key: 'admin', href: '/admin', icon: 'overview', title: t.admin.title });
  if (isCarrier) tiles.push({ key: 'carrier', href: '/carrier', icon: 'verifications', title: t.carrier.title });
  tiles.push({ key: 'vehicles', href: '/vehicles', icon: 'truck', title: t.vehicles.title });
  tiles.push({ key: 'companies', href: '/companies', icon: 'building', title: t.companies.title });

  return (
    <div className="acct">
      <header className="acct-hero">
        <div className="l-wrap">
          {nav}
          <div className="acct-head">
            <span className="acct-avatar" aria-hidden="true">
              {initials(me.fullName)}
            </span>
            <div className="acct-id">
              <p className="l-eyebrow">{a.title}</p>
              <h1>
                {a.hello} <span>{me.fullName}</span>
              </h1>
              <p className="acct-sub">{a.sub}</p>
              <ul className="acct-roles" aria-label={a.roles}>
                {me.roles.map((r) => (
                  <li key={r}>{t.roles[r as keyof Dictionary['roles']] ?? r}</li>
                ))}
              </ul>
            </div>
            {(isCustomer || seesJobs) && (
              <div className="acct-cta">
                {isCustomer && (
                  <Link className="l-btn primary" href={`/${locale}/requests/new`}>
                    <Icon name="plus" size={18} />
                    {a.newRequest}
                  </Link>
                )}
                {seesJobs && (
                  <Link className={`l-btn ${isCustomer ? 'ghost' : 'primary'}`} href={`/${locale}/jobs`}>
                    <Icon name="search" size={18} />
                    {a.findJobs}
                  </Link>
                )}
                {seesJobs && (
                  <Link className="l-btn ghost" href={`/${locale}/trips?free=1`}>
                    <Icon name="truck" size={18} />
                    {t.availability.button}
                  </Link>
                )}
                {seesJobs && (
                  <Link className="l-btn ghost" href={`/${locale}/trips?empty=1`}>
                    <Icon name="route" size={18} />
                    {t.returns.button}
                  </Link>
                )}
                {(isCarrier || isStaff) && (
                  <a className="l-btn ghost" target="_blank" rel="noopener noreferrer" href={whatsappLink(null, t.invite.text.replace('{url}', `${window.location.origin}/${locale}/register?role=carrier`))}>
                    <Icon name="users" size={18} />
                    {t.invite.button}
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="l-wrap acct-body">
        <section aria-labelledby="acct-quick">
          <h2 id="acct-quick" className="acct-h2">
            {a.quick}
          </h2>
          <nav className="acct-tiles" aria-labelledby="acct-quick">
            {tiles.map((tile) => (
              <Link key={tile.key} className="acct-tile" href={`/${locale}${tile.href}`}>
                <span className="acct-tile-ic" aria-hidden="true">
                  <Icon name={tile.icon} size={22} />
                </span>
                <span className="acct-tile-txt">
                  <strong>
                    {tile.title}
                    {tile.badge}
                  </strong>
                  <small>{a.desc[tile.key]}</small>
                </span>
                <span className="acct-tile-go" aria-hidden="true">
                  <Icon name="chevron" size={18} />
                </span>
              </Link>
            ))}
          </nav>
        </section>

        <div className="acct-cols">
          <form className="card form acct-card" onSubmit={save}>
            <div className="acct-card-head">
              <span className="acct-tile-ic" aria-hidden="true">
                <Icon name="user" size={20} />
              </span>
              <div>
                <h2>{t.profile.title}</h2>
                <p className="muted">{a.profileHint}</p>
              </div>
            </div>
            <label>
              {t.form.fullName}
              <input name="fullName" defaultValue={me.fullName} required minLength={2} maxLength={80} />
            </label>
            <label>
              {t.profile.language}
              <select name="locale" defaultValue={me.locale}>
                <option value="ar">العربية</option>
                <option value="fr">Français</option>
              </select>
            </label>
            {(me.phone || me.email) && (
              <div className="acct-contact">
                <span className="muted">{a.contact}</span>
                {me.phone && <span dir="ltr">{me.phone}</span>}
                {me.email && <span dir="ltr">{me.email}</span>}
              </div>
            )}
            {status && <p role="status">{status}</p>}
            <button className="button primary" type="submit">
              {t.common.save}
            </button>
          </form>

          <div className="acct-sec">
            <ChangePassword t={t} />
            <SecurityPanel locale={locale} t={t} staff={isStaff} />
          </div>
        </div>
      </div>
    </div>
  );
}
