// Zod-free, used by the web list and by the server for phone notifications: one wording everywhere.
import type { CarrierDocumentType, CompanyDocumentType, NotificationType, VehicleDocumentType } from './constants';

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
    'cargo.nearby': 'طلب جديد في منطقة عملك',
    'message.received': 'وصلتك رسالة جديدة',
    'account.password_changed': 'تغيرت كلمة مرور حسابك. إذا لم تكن أنت، اتصل بالإدارة فوراً',
    'document.expiring': 'وثيقة ستنتهي قريباً',
    'document.expired': 'وثيقة انتهت صلاحيتها',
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
    'cargo.nearby': 'Nouvelle demande dans votre zone de travail',
    'message.received': 'Vous avez reçu un nouveau message',
    'account.password_changed': 'Votre mot de passe a été changé. Si ce n’est pas vous, contactez vite l’administration',
    'document.expiring': 'Document bientôt expiré',
    'document.expired': 'Document expiré',
  },
};

export type AnyDocumentType = VehicleDocumentType | CarrierDocumentType | CompanyDocumentType;
export const DOCUMENT_NAMES: Record<NotificationLocale, Record<AnyDocumentType, string>> = {
  ar: {
    CARTE_GRISE: 'البطاقة الرمادية',
    INSURANCE: 'التأمين',
    TECHNICAL_INSPECTION: 'الفحص التقني',
    TRANSPORT_AUTHORIZATION: 'رخصة النقل',
    TRAILER_CARTE_GRISE: 'البطاقة الرمادية للمقطورة',
    TRAILER_INSURANCE: 'تأمين المقطورة',
    TRAILER_TECHNICAL_INSPECTION: 'الفحص التقني للمقطورة',
    SANITARY_APPROVAL: 'الاعتماد الصحي',
    OTHER: 'وثيقة أخرى',
    DRIVING_LICENSE: 'رخصة السياقة',
    PROFESSIONAL_CARD: 'البطاقة المهنية',
    COMMERCIAL_REGISTER: 'السجل التجاري',
    ICE_CERTIFICATE: 'شهادة ICE',
    TRANSPORT_LICENSE: 'رخصة/اعتماد النقل',
  },
  fr: {
    CARTE_GRISE: 'Carte grise',
    INSURANCE: 'Assurance',
    TECHNICAL_INSPECTION: 'Visite technique',
    TRANSPORT_AUTHORIZATION: 'Autorisation de transport',
    TRAILER_CARTE_GRISE: 'Carte grise de la remorque',
    TRAILER_INSURANCE: 'Assurance de la remorque',
    TRAILER_TECHNICAL_INSPECTION: 'Visite technique de la remorque',
    SANITARY_APPROVAL: 'Agrément sanitaire',
    OTHER: 'Autre document',
    DRIVING_LICENSE: 'Permis de conduire',
    PROFESSIONAL_CARD: 'Carte professionnelle',
    COMMERCIAL_REGISTER: 'Registre de commerce',
    ICE_CERTIFICATE: 'Attestation ICE',
    TRANSPORT_LICENSE: 'Agrément de transport',
  },
};

type Data = Record<string, unknown>;

/** One line of text. A cargo match also says from where to where, a document which one and until when. */
export function notificationText(locale: NotificationLocale, type: string, data: Data = {}): string {
  const text = (NOTIFICATION_TEXTS[locale] as Record<string, string>)[type] ?? type;
  if (typeof data.documentType === 'string' && typeof data.expiresOn === 'string') {
    const name = (DOCUMENT_NAMES[locale] as Record<string, string>)[data.documentType] ?? data.documentType;
    // The marks keep a plate and a date readable inside an Arabic sentence.
    const ltr = (s: string) => `\u2066${s}\u2069`;
    // Non-breaking hyphens: a date is never cut between two lines.
    const until = data.expiresOn.replace(/-/g, '\u2011');
    const plate = typeof data.plateNumber === 'string' ? ` ${ltr(data.plateNumber)}` : '';
    return locale === 'ar' ? `${text}: ${name}${plate} (${ltr(until)})` : `${text} : ${name}${plate} (${until})`;
  }
  const from = data[locale === 'ar' ? 'fromAr' : 'fromFr'];
  const to = data[locale === 'ar' ? 'toAr' : 'toFr'];
  if (typeof from !== 'string' || typeof to !== 'string') return text;
  return locale === 'ar' ? `${text}: من ${from} إلى ${to}` : `${text} : ${from} → ${to}`;
}

/** Where a notification leads: the booking once there is one, else the request; for a document, the page to renew it. */
export function notificationPath(locale: NotificationLocale, data: Data): string | null {
  if (typeof data.conversationId === 'string') return `/${locale}/messages/${data.conversationId}`;
  if (typeof data.bookingId === 'string') return `/${locale}/bookings/${data.bookingId}`;
  if (typeof data.requestId === 'string') return `/${locale}/requests/${data.requestId}`;
  if (typeof data.vehicleId === 'string') return `/${locale}/vehicles/${data.vehicleId}`;
  if (typeof data.companyId === 'string') return `/${locale}/companies/${data.companyId}`;
  if (typeof data.documentType === 'string') return `/${locale}/carrier`;
  return null;
}
