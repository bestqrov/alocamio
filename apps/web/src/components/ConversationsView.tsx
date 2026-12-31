'use client';

import Link from 'next/link';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { ConversationHead, ConversationRow, Page } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { dateTime } from './OfferCard';
import { cityLabel } from './RequestsList';

/** The other side. The customer stays "the customer" until the booking; a carrier without a name, its vehicle. */
export const chatName = (t: Dictionary, c: ConversationHead) => c.counterpart ?? (c.as === 'CARRIER' ? t.chat.customer : t.categories[c.vehicleCategory]);

export function ConversationsView({ locale, t }: { locale: Locale; t: Dictionary }) {
  const c = t.chat;
  const { data, error } = useLoad<Page<ConversationRow>>('/conversations?pageSize=50', locale);
  if (error) return <p className="error">{errorMessage(t, error)}</p>;
  if (!data) return <p>{t.account.loading}</p>;
  if (!data.items.length) return <p className="muted">{c.empty}</p>;
  return (
    <ul className="list">
      {data.items.map((x) => (
        <li key={x.offerId} className={`card${x.unread ? ' unread' : ''}`}>
          <Link className="row" href={`/${locale}/messages/${x.offerId}`}>
            <strong>{chatName(t, x)}</strong>
            {x.unread > 0 && <span className="chat-count">{c.unread.replace('{n}', String(x.unread))}</span>}
          </Link>
          <p className="chat-preview" dir="auto">
            {x.last.mine && `${c.you}: `}
            {x.last.text ?? `🎤 ${c.voice.replace('{n}', String(x.last.audio?.durationSec ?? '—'))}`}
          </p>
          <small className="muted">
            {cityLabel(x.pickupCity, locale)} → {cityLabel(x.dropoffCity, locale)} · {dateTime(x.last.createdAt, locale)}
          </small>
        </li>
      ))}
    </ul>
  );
}
