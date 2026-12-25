// Phase 8 texts (two-factor sign-in). Merged into the main dictionaries.

export const securityAr = {
  security: {
    title: 'الأمان: التحقق بخطوتين',
    otp: 'رمز التطبيق (6 أرقام) أو رمز استرجاع',
    otpHint: 'افتح تطبيق المصادقة (Google Authenticator، Authy…) وأدخل الرمز.',
    enabled: 'التحقق بخطوتين مفعل.',
    disabled: 'التحقق بخطوتين غير مفعل.',
    requiredForAdmin: 'إلزامي للوصول إلى لوحة الإدارة.',
    start: 'تفعيل التحقق بخطوتين',
    step1: 'أضف هذا المفتاح في تطبيق المصادقة (أو افتح الرابط على الهاتف):',
    openApp: 'فتح في تطبيق المصادقة',
    step2: 'أدخل الرمز الذي يظهر في التطبيق:',
    confirm: 'تأكيد',
    recoveryTitle: 'رموز الاسترجاع',
    recoveryHint: 'احتفظ بها في مكان آمن. يُستعمل كل رمز مرة واحدة إذا فقدت هاتفك. لن تظهر مرة أخرى.',
    recoveryLeft: 'رموز استرجاع متبقية: {n}',
    disable: 'إيقاف التحقق بخطوتين',
    password: 'كلمة المرور',
    code: 'رمز التطبيق أو رمز استرجاع',
  },
  securityErrors: {
    mfa_required: 'أدخل رمز التحقق بخطوتين.',
    invalid_otp: 'الرمز غير صحيح أو مستعمل من قبل.',
    mfa_already_enabled: 'التحقق بخطوتين مفعل من قبل.',
    mfa_setup_required: 'ابدأ التفعيل من جديد.',
    mfa_not_enabled: 'التحقق بخطوتين غير مفعل.',
  },
};

export type SecurityDictionary = typeof securityAr;

export const securityFr: SecurityDictionary = {
  security: {
    title: 'Sécurité : validation en deux étapes',
    otp: "Code de l'application (6 chiffres) ou code de secours",
    otpHint: "Ouvrez votre application d'authentification (Google Authenticator, Authy…) et saisissez le code.",
    enabled: 'La validation en deux étapes est activée.',
    disabled: "La validation en deux étapes n'est pas activée.",
    requiredForAdmin: "Obligatoire pour accéder à l'administration.",
    start: 'Activer la validation en deux étapes',
    step1: "Ajoutez cette clé dans votre application d'authentification (ou ouvrez le lien sur le téléphone) :",
    openApp: "Ouvrir dans l'application",
    step2: "Saisissez le code affiché par l'application :",
    confirm: 'Confirmer',
    recoveryTitle: 'Codes de secours',
    recoveryHint: "Conservez-les en lieu sûr. Chaque code sert une seule fois si vous perdez votre téléphone. Ils ne seront plus affichés.",
    recoveryLeft: 'Codes de secours restants : {n}',
    disable: 'Désactiver la validation en deux étapes',
    password: 'Mot de passe',
    code: "Code de l'application ou code de secours",
  },
  securityErrors: {
    mfa_required: 'Saisissez le code de validation en deux étapes.',
    invalid_otp: 'Code incorrect ou déjà utilisé.',
    mfa_already_enabled: 'La validation en deux étapes est déjà activée.',
    mfa_setup_required: "Recommencez l'activation.",
    mfa_not_enabled: "La validation en deux étapes n'est pas activée.",
  },
};
