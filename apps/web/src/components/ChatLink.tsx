import Link from 'next/link';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { Icon } from './Icon';

/** Opens the conversation about an offer, with what is still unread. */
export function ChatLink({ locale, t, offerId, unread }: { locale: Locale; t: Dictionary; offerId: string; unread?: number }) {
  return (
    <Link className="button small chat-link" href={`/${locale}/messages/${offerId}`}>
      <Icon name="chat" size={18} />
      {t.chat.open}
      {!!unread && <span className="chat-count">{t.chat.unread.replace('{n}', String(unread))}</span>}
    </Link>
  );
}
