// Dependency-free values that browser code can import without pulling in Zod (low-bandwidth friendly).
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** Vehicle classes from the product spec (§1.2), smallest to largest. */
export const VEHICLE_CATEGORIES = [
  'TRIPORTEUR',
  'SMALL_UTILITY',
  'PICKUP',
  'CAMIONNETTE',
  'FOURGON',
  'TRUCK',
  'SPECIALIZED_TRUCK',
  'REFRIGERATED_TRUCK',
] as const;
export type VehicleCategory = (typeof VEHICLE_CATEGORIES)[number];

export const VEHICLE_DOCUMENT_TYPES = [
  'CARTE_GRISE',
  'INSURANCE',
  'TECHNICAL_INSPECTION',
  'TRANSPORT_AUTHORIZATION',
  'OTHER',
] as const;
export type VehicleDocumentType = (typeof VEHICLE_DOCUMENT_TYPES)[number];

export const VERIFICATION_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const COMPANY_MEMBER_ROLES = ['OWNER', 'MANAGER', 'DRIVER'] as const;
export type CompanyMemberRole = (typeof COMPANY_MEMBER_ROLES)[number];

/** Accepted upload types for documents, checked against the file's real content, not only its name. */
export const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

/** Physical limits used to reject impossible values; not a legal limit per vehicle class. */
export const VEHICLE_MAX_WEIGHT_KG = 60_000;
export const VEHICLE_MAX_DIMENSION_CM = 2_000;

/**
 * Documents attached to a carrier (person) or a company, not to a vehicle.
 * The national ID card (CIN) is deliberately not collected: law 09-08 / CNDP review first.
 */
export const CARRIER_DOCUMENT_TYPES = ['DRIVING_LICENSE', 'PROFESSIONAL_CARD', 'OTHER'] as const;
export const COMPANY_DOCUMENT_TYPES = ['COMMERCIAL_REGISTER', 'ICE_CERTIFICATE', 'TRANSPORT_LICENSE', 'OTHER'] as const;
export type CarrierDocumentType = (typeof CARRIER_DOCUMENT_TYPES)[number];
export type CompanyDocumentType = (typeof COMPANY_DOCUMENT_TYPES)[number];
