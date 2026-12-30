// Zod-free, used by the web list and by the server for phone notifications: one wording everywhere.
import type { NotificationType } from './constants';

export type NotificationLocale = 'ar' | 'fr';

export const NOTIFICATION_TEXTS: Record<NotificationLocale, Record<NotificationType, string>> = {
  ar: {
    'offer.received': 'وصلك عرض جديد على طلبك',
    'offer.revised': 'عدّل الناقل عرضه',
    'offer.countered': 'اقترح الزبون سعراً آخر',
    'offer.rejected': 'رُفض عرضك',
    'offer.withdrawn': 'سحب الناقل عرضه',
    'offer.accepted': 'قُبل عرضك: تم الحجز',
    'booking.pickup_started': 'الناقل في الطريق إلى مكان التحميل',
    'booking.picked_up': 'تم تحميل سلعك',
    'booking.delivered': 'صرّح الناقل بالتسليم: أكد الاستلام',
    'booking.completed': 'أكد الزبون الاستلام: انتهى النقل',
    'booking.cancelled': 'أُلغي الحجز',
    'booking.payment_reported': 'صرّح الناقل بالأداء',
    'dispute.opened': 'فُتحت شكاية',
    'dispute.resolved': 'بتّت الإدارة في الشكاية',
    'review.received': 'وصلك تقييم جديد',
    'cargo.match': 'حمولة جديدة تناسب مركبتك',
  },
  fr: {
    'offer.received': 'Nouvelle offre sur votre demande',
    'offer.revised': 'Le transporteur a modifié son offre',
    'offer.countered': 'Le client propose un autre prix',
    'offer.rejected': 'Votre offre a été refusée',
    'offer.withdrawn': 'Le transporteur a retiré son offre',
    'offer.accepted': 'Offre acceptée : réservation confirmée',
    'booking.pickup_started': 'Le transporteur est en route vers le chargement',
    'booking.picked_up': 'Votre marchandise a été chargée',
    'booking.delivered': 'Livraison déclarée : confirmez la réception',
    'booking.completed': 'Réception confirmée : transport terminé',
    'booking.cancelled': 'Réservation annulée',
    'booking.payment_reported': 'Paiement déclaré par le transporteur',
    'dispute.opened': 'Un litige a été ouvert',
    'dispute.resolved': "L'administration a tranché le litige",
    'review.received': 'Nouvelle évaluation reçue',
    'cargo.match': 'Nouveau chargement compatible avec votre véhicule',
  },
};

type Data = Record<string, unknown>;

/** One line of text. A cargo match also says from where to where, when known. */
export function notificationText(locale: NotificationLocale, type: string, data: Data = {}): string {
  const text = (NOTIFICATION_TEXTS[locale] as Record<string, string>)[type] ?? type;
  const from = data[locale === 'ar' ? 'fromAr' : 'fromFr'];
  const to = data[locale === 'ar' ? 'toAr' : 'toFr'];
  if (typeof from !== 'string' || typeof to !== 'string') return text;
  return locale === 'ar' ? `${text}: من ${from} إلى ${to}` : `${text} : ${from} → ${to}`;
}

/** Where a notification leads: the booking once there is one, else the request. */
export function notificationPath(locale: NotificationLocale, data: Data): string | null {
  if (typeof data.bookingId === 'string') return `/${locale}/bookings/${data.bookingId}`;
  if (typeof data.requestId === 'string') return `/${locale}/requests/${data.requestId}`;
  return null;
}
