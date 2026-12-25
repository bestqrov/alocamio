export const ROLES = ['CUSTOMER', 'CARRIER', 'COMPANY', 'ADMIN', 'SUPPORT'] as const;
export type Role = (typeof ROLES)[number];

/** Roles a person may pick for themselves at sign-up. Everything else is granted by an admin. */
export const SELF_ASSIGNABLE_ROLES = ['CUSTOMER', 'CARRIER'] as const satisfies readonly Role[];
export type SelfAssignableRole = (typeof SELF_ASSIGNABLE_ROLES)[number];

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const LOCALES = ['ar', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'ar';
