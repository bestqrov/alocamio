'use client';

import Link from 'next/link';
import { useState } from 'react';
import { notificationPath, notificationText } from '@alocamio/shared/notification-texts';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { NotificationItem, Page } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { PushToggle } from './PushToggle';

export function NotificationsView({ locale, t }: { locale: Locale; t: Dictionary }) {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad<Page<NotificationItem> & { unread: number }>(`/notifications?page=${page}&pageSize=30`, locale);
  const [failure, setFailure] = useState<string | null>(null);

  async function markAll() {
    try {
      await api.post('/notifications/read', { all: true });
      await reload();
    } catch (err) {
      setFailure(errorMessage(t, err));
    }
  }

  async function open(n: NotificationItem) {
    if (!n.readAt) await api.post('/notifications/read', { ids: [n.id] }).catch(() => undefined);
  }

  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  if (!data) return <p>{t.account.loading}</p>;
  return (
    <div className="stack">
      <PushToggle locale={locale} t={t} />
      <div className="row">
        <span className="muted">{t.notifications.unread.replace('{n}', String(data.unread))}</span>
        {data.unread > 0 && (
          <button className="button small" type="button" onClick={markAll}>
            {t.notifications.markAll}
          </button>
        )}
      </div>
      {failure && <p className="error">{failure}</p>}
      {data.items.length === 0 && <p className="muted">{t.notifications.empty}</p>}
      <ul className="list">
        {data.items.map((n) => {
          const href = notificationPath(locale, n.data);
          const text = notificationText(locale, n.type, n.data);
          return (
            <li key={n.id} className={`card notification${n.readAt ? '' : ' unread'}`}>
              {href ? (
                <Link href={href} onClick={() => void open(n)}>
                  {text}
                </Link>
              ) : (
                text
              )}
              <small className="muted"> · {new Date(n.createdAt).toLocaleString(locale === 'ar' ? 'ar-MA' : 'fr-FR')}</small>
            </li>
          );
        })}
      </ul>
      <div className="row-actions">
        <button className="button small" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
          {t.admin.previous}
        </button>
        <button className="button small" type="button" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>
          {t.admin.next}
        </button>
      </div>
    </div>
  );
}
