import type { Locale } from './config';

const ar = {
  meta: { title: 'ألو كاميو — النقل ببساطة', description: 'منصة تربط الزبناء بالناقلين في المغرب' },
  nav: { home: 'الرئيسية', login: 'تسجيل الدخول', register: 'إنشاء حساب', account: 'حسابي', otherLocale: 'Français' },
  home: {
    headline: 'انقل سلعتك بسهولة',
    sub: 'اطلب ناقلاً، قارن العروض، وتابع التسليم.',
    cta: 'ابدأ الآن',
  },
  form: {
    fullName: 'الاسم الكامل',
    phone: 'رقم الهاتف',
    phoneHint: 'مثال: 0612345678',
    email: 'البريد الإلكتروني (اختياري)',
    identifier: 'رقم الهاتف أو البريد الإلكتروني',
    password: 'كلمة المرور',
    passwordHint: '10 أحرف على الأقل',
    role: 'أنا',
    roleCustomer: 'زبون، أريد نقل سلعة',
    roleCarrier: 'ناقل، عندي مركبة',
    submitLogin: 'دخول',
    submitRegister: 'إنشاء الحساب',
    working: 'جارٍ الإرسال…',
    haveAccount: 'عندك حساب؟',
    noAccount: 'ما عندكش حساب؟',
  },
  account: {
    title: 'حسابي',
    roles: 'الأدوار',
    logout: 'تسجيل الخروج',
    loading: 'جارٍ التحميل…',
  },
  roles: { CUSTOMER: 'زبون', CARRIER: 'ناقل', COMPANY: 'شركة', ADMIN: 'مدير', SUPPORT: 'دعم' },
  errors: {
    generic: 'وقع خطأ. حاول مرة أخرى.',
    network: 'تعذر الاتصال. تحقق من الإنترنت.',
    invalid_credentials: 'المعلومات غير صحيحة.',
    account_exists: 'يوجد حساب بهذا الرقم أو البريد.',
    account_suspended: 'هذا الحساب موقوف. تواصل مع الدعم.',
    validation_failed: 'تحقق من المعلومات المدخلة.',
    rate_limited: 'محاولات كثيرة. انتظر دقيقة.',
    invalid_phone: 'رقم الهاتف غير صحيح.',
    invalid_email: 'البريد الإلكتروني غير صحيح.',
    password_too_short: 'كلمة المرور قصيرة جداً.',
    phone_or_email_required: 'أدخل رقم الهاتف أو البريد.',
  },
};

export type Dictionary = typeof ar;

// Typed as Dictionary: a missing French key is a compile error.
const fr: Dictionary = {
  meta: { title: 'ALO CAMIO — Le transport, simplement', description: 'La plateforme qui relie clients et transporteurs au Maroc' },
  nav: { home: 'Accueil', login: 'Connexion', register: 'Créer un compte', account: 'Mon compte', otherLocale: 'العربية' },
  home: {
    headline: 'Transportez vos marchandises facilement',
    sub: 'Demandez un transporteur, comparez les offres, suivez la livraison.',
    cta: 'Commencer',
  },
  form: {
    fullName: 'Nom complet',
    phone: 'Téléphone',
    phoneHint: 'Ex. : 0612345678',
    email: 'E-mail (facultatif)',
    identifier: 'Téléphone ou e-mail',
    password: 'Mot de passe',
    passwordHint: '10 caractères minimum',
    role: 'Je suis',
    roleCustomer: 'Client, je veux transporter',
    roleCarrier: 'Transporteur, j’ai un véhicule',
    submitLogin: 'Se connecter',
    submitRegister: 'Créer le compte',
    working: 'Envoi…',
    haveAccount: 'Déjà un compte ?',
    noAccount: 'Pas encore de compte ?',
  },
  account: {
    title: 'Mon compte',
    roles: 'Rôles',
    logout: 'Se déconnecter',
    loading: 'Chargement…',
  },
  roles: { CUSTOMER: 'Client', CARRIER: 'Transporteur', COMPANY: 'Entreprise', ADMIN: 'Administrateur', SUPPORT: 'Support' },
  errors: {
    generic: 'Une erreur est survenue. Réessayez.',
    network: 'Connexion impossible. Vérifiez internet.',
    invalid_credentials: 'Identifiants incorrects.',
    account_exists: 'Un compte existe déjà avec ce numéro ou cet e-mail.',
    account_suspended: 'Ce compte est suspendu. Contactez le support.',
    validation_failed: 'Vérifiez les informations saisies.',
    rate_limited: 'Trop de tentatives. Attendez une minute.',
    invalid_phone: 'Numéro de téléphone invalide.',
    invalid_email: 'E-mail invalide.',
    password_too_short: 'Mot de passe trop court.',
    phone_or_email_required: 'Saisissez un téléphone ou un e-mail.',
  },
};

const dictionaries: Record<Locale, Dictionary> = { ar, fr };

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}
