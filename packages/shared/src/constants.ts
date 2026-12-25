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

// ---------- Phase 3: cargo and transport requests ----------

export const CARGO_CATEGORIES = [
  'MOVING',
  'FURNITURE',
  'APPLIANCES',
  'CONSTRUCTION_MATERIALS',
  'FOOD_DRY',
  'FRESH_PRODUCE',
  'FROZEN',
  'AGRICULTURAL',
  'PARCELS',
  'TEXTILES',
  'MACHINERY',
  'OTHER',
] as const;
export type CargoCategory = (typeof CARGO_CATEGORIES)[number];

export const QUANTITY_UNITS = ['PIECE', 'BOX', 'PALLET', 'BAG', 'CRATE', 'OTHER'] as const;
export type QuantityUnit = (typeof QUANTITY_UNITS)[number];

export const LOADING_RESPONSIBILITIES = ['CUSTOMER', 'CARRIER', 'SHARED'] as const;
export type LoadingResponsibility = (typeof LOADING_RESPONSIBILITIES)[number];

/** Request lifecycle from the spec (§11). Transitions are enforced by the API's state service. */
export const REQUEST_STATUSES = [
  'DRAFT',
  'PUBLISHED',
  'OFFERS_RECEIVED',
  'NEGOTIATING',
  'BOOKED',
  'PICKUP_PENDING',
  'IN_TRANSIT',
  'DELIVERED_PENDING_CONFIRMATION',
  'COMPLETED',
  'CANCELLED',
  'DISPUTED',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** Statuses in which carriers can still discover a request and make offers. */
export const OPEN_REQUEST_STATUSES = ['PUBLISHED', 'OFFERS_RECEIVED', 'NEGOTIATING'] as const satisfies readonly RequestStatus[];

/**
 * Indicative payload per vehicle class, only to suggest a class to the customer.
 * Real limits come from each carrier's registered vehicle.
 */
export const VEHICLE_CATEGORY_TYPICAL_MAX_KG: Record<VehicleCategory, number> = {
  TRIPORTEUR: 500,
  SMALL_UTILITY: 800,
  PICKUP: 1_000,
  FOURGON: 1_500,
  CAMIONNETTE: 3_500,
  TRUCK: 20_000,
  SPECIALIZED_TRUCK: 30_000,
  REFRIGERATED_TRUCK: 20_000,
};

export const MAX_CARGO_ITEMS = 20;
export const MAX_REQUEST_PHOTOS = 8;
export const MAX_REQUEST_VIDEOS = 1;
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 30 * 1024 * 1024;
export const VIDEO_MAX_SECONDS = 30;
export const MAX_FLEXIBLE_DAYS = 7;

/** Rough bounding box of Morocco including the southern provinces (launch is domestic only). */
export const MOROCCO_BOUNDS = { minLat: 20.7, maxLat: 36.0, minLng: -17.2, maxLng: -0.9 } as const;
