'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { MeResponse } from '@alocamio/shared';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import { clearDraft } from '@/lib/request-draft';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { SecurityPanel } from './SecurityPanel';

export function AccountView({ locale, t }: { locale: Locale; t: Dictionary }) {
  const router = useRouter();
  const { data: me, error, setData } = useLoad<MeResponse>('/auth/me', locale);
  const { data: unread } = useLoad<{ unread: number }>('/notifications/unread-count', locale);
  const [status, setStatus] = useState<string | null>(null);

  async function logout() {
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

  if (error) return <p className="error" role="alert">{errorMessage(t, error)}</p>;
  if (!me) return <p>{t.account.loading}</p>;

  const isCarrier = me.roles.includes('CARRIER');
  const isCustomer = me.roles.includes('CUSTOMER');
  const seesJobs = isCarrier || me.roles.includes('COMPANY');

  return (
    <div className="stack">
      <nav className="tiles" aria-label={t.account.title}>
        {isCustomer && <Link className="tile" href={`/${locale}/requests`}>{t.requests.title}</Link>}
        {seesJobs && <Link className="tile" href={`/${locale}/jobs`}>{t.jobs.title}</Link>}
        {seesJobs && <Link className="tile" href={`/${locale}/trips`}>{t.trips.title}</Link>}
        {seesJobs && <Link className="tile" href={`/${locale}/offers`}>{t.offers.title}</Link>}
        <Link className="tile" href={`/${locale}/notifications`}>
          🔔 {t.notifications.title}
          {unread && unread.unread > 0 && <span className="count">{unread.unread}</span>}
        </Link>
        <Link className="tile" href={`/${locale}/bookings`}>{t.bookings.title}</Link>
        {(me.roles.includes('ADMIN') || me.roles.includes('SUPPORT')) && <Link className="tile" href={`/${locale}/admin`}>🛠 {t.admin.title}</Link>}
        {isCarrier && <Link className="tile" href={`/${locale}/carrier`}>{t.carrier.title}</Link>}
        <Link className="tile" href={`/${locale}/vehicles`}>{t.vehicles.title}</Link>
        <Link className="tile" href={`/${locale}/companies`}>{t.companies.title}</Link>
      </nav>
      <SecurityPanel locale={locale} t={t} staff={me.roles.includes('ADMIN') || me.roles.includes('SUPPORT')} />

      <form className="card form" onSubmit={save}>
        <h2>{t.profile.title}</h2>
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
        {me.phone && <p dir="ltr">{me.phone}</p>}
        {me.email && <p dir="ltr">{me.email}</p>}
        <p>
          {t.account.roles}: {me.roles.map((r) => t.roles[r as keyof Dictionary['roles']] ?? r).join(locale === 'ar' ? '، ' : ', ')}
        </p>
        {status && <p role="status">{status}</p>}
        <button className="button primary" type="submit">{t.common.save}</button>
      </form>

      <button className="button" type="button" onClick={logout}>
        {t.account.logout}
      </button>
    </div>
  );
}
