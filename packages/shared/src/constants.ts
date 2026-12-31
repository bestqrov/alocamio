// Dependency-free values that browser code can import without pulling in Zod (low-bandwidth friendly).
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** Vehicle classes from the product spec (§1.2), smallest to largest. */
export const VEHICLE_CATEGORIES = [
  'MOTORCYCLE',
  'TRIPORTEUR',
  'SMALL_UTILITY',
  'PICKUP',
  'CAMIONNETTE',
  'FOURGON',
  'TRUCK',
  'HEAVY_TRUCK',
  'SEMI_TRAILER',
  'SPECIALIZED_TRUCK',
  'REFRIGERATED_TRUCK',
] as const;
export type VehicleCategory = (typeof VEHICLE_CATEGORIES)[number];

export const VEHICLE_DOCUMENT_TYPES = [
  'CARTE_GRISE',
  'INSURANCE',
  'TECHNICAL_INSPECTION',
  'TRANSPORT_AUTHORIZATION',
  'TRAILER_CARTE_GRISE',
  'TRAILER_INSURANCE',
  'TRAILER_TECHNICAL_INSPECTION',
  'SANITARY_APPROVAL',
  'OTHER',
] as const;
export type VehicleDocumentType = (typeof VEHICLE_DOCUMENT_TYPES)[number];

export const VEHICLE_BODY_TYPES = ['BOX', 'CURTAINSIDER', 'FLATBED', 'TIPPER', 'TANKER', 'LIVESTOCK', 'CONTAINER', 'OTHER'] as const;
export type VehicleBodyType = (typeof VEHICLE_BODY_TYPES)[number];

/** Classes that may pull a trailer; a semi-trailer truck always has one. */
export const TRAILER_CATEGORIES = ['TRUCK', 'HEAVY_TRUCK', 'SEMI_TRAILER', 'SPECIALIZED_TRUCK', 'REFRIGERATED_TRUCK'] as const satisfies readonly VehicleCategory[];

/** What a request is, derived from its route and vehicle. The kind of cargo is a separate field. */
export const SERVICE_TYPES = ['MOTO_DELIVERY', 'LOCAL_TRANSPORT', 'INTERCITY'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const VERIFICATION_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const COMPANY_MEMBER_ROLES = ['OWNER', 'MANAGER', 'DRIVER'] as const;
export type CompanyMemberRole = (typeof COMPANY_MEMBER_ROLES)[number];

/** Accepted upload types for documents, checked against the file's real content, not only its name. */
export const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

/** Physical limits used to reject impossible values; not a legal limit per vehicle class. */
export const VEHICLE_MAX_WEIGHT_KG = 60_000;
/** Road-train gross weight ceiling used only to reject typing mistakes. */
export const VEHICLE_MAX_GROSS_KG = 100_000;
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
  'FISH_SEAFOOD',
  'AGRICULTURAL',
  'PARCELS',
  'TEXTILES',
  'MACHINERY',
  'OTHER',
  'DOCUMENTS',
  'SHOPPING',
] as const;
export type CargoCategory = (typeof CARGO_CATEGORIES)[number];

/** Cargo that is normally carried cold: the form ticks refrigeration by itself; the customer can still change it. */
export const COLD_CARGO_CATEGORIES = ['FROZEN', 'FISH_SEAFOOD'] as const satisfies readonly CargoCategory[];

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
  MOTORCYCLE: 50,
  TRIPORTEUR: 500,
  SMALL_UTILITY: 800,
  PICKUP: 1_000,
  FOURGON: 1_500,
  CAMIONNETTE: 3_500,
  TRUCK: 20_000,
  HEAVY_TRUCK: 25_000,
  SEMI_TRAILER: 30_000,
  SPECIALIZED_TRUCK: 30_000,
  REFRIGERATED_TRUCK: 20_000,
};

/**
 * Indicative cargo space per vehicle class (length, width, height in cm). Like the payload above, only to suggest a class:
 * a real vehicle is always checked against its own registered dimensions.
 */
export const VEHICLE_CATEGORY_TYPICAL_BOX_CM: Record<VehicleCategory, readonly [number, number, number]> = {
  MOTORCYCLE: [60, 50, 50],
  TRIPORTEUR: [180, 120, 120],
  SMALL_UTILITY: [170, 120, 110],
  PICKUP: [220, 150, 150],
  FOURGON: [320, 175, 185],
  CAMIONNETTE: [430, 200, 210],
  TRUCK: [720, 240, 240],
  HEAVY_TRUCK: [900, 245, 260],
  SEMI_TRAILER: [1360, 245, 270],
  SPECIALIZED_TRUCK: [1360, 245, 270],
  REFRIGERATED_TRUCK: [720, 240, 230],
};

// ---------- Moving (رحيل): a service some vehicles offer, not a vehicle class ----------

export const MOVING_KINDS = ['FULL', 'PARTIAL', 'FURNITURE', 'OFFICE'] as const;
export type MovingKind = (typeof MOVING_KINDS)[number];
export const MOVING_SIZES = ['FEW', 'ROOM_1', 'ROOMS_2', 'ROOMS_3', 'ROOMS_4'] as const;
export type MovingSize = (typeof MOVING_SIZES)[number];
/** Indicative volume per size, as a starting point the customer can correct. */
export const MOVING_SIZE_M3: Record<MovingSize, number> = { FEW: 4, ROOM_1: 10, ROOMS_2: 18, ROOMS_3: 28, ROOMS_4: 40 };
/** Indicative weight of household goods: nobody weighs a flat, so the weight follows the volume and stays an estimate. */
export const MOVING_KG_PER_M3 = 120;
export const MAX_MOVING_M3 = 150;
export const MAX_MOVING_HELPERS = 10;
export const MIN_FLOOR = -3;
export const MAX_FLOOR = 60;

/** What the customer wants to move, asked first: the form then shows only what matters for it. */
export const CARGO_PURPOSES = ['MOVING', 'FURNITURE', 'PARCEL', 'SHOPPING', 'BUILDING', 'FARM', 'COLD', 'GOODS'] as const;
export type CargoPurpose = (typeof CARGO_PURPOSES)[number];
/** Every cargo category belongs to exactly one purpose; the first one is the default. */
export const PURPOSE_CATEGORIES: Record<CargoPurpose, readonly CargoCategory[]> = {
  MOVING: ['MOVING'],
  FURNITURE: ['FURNITURE', 'APPLIANCES'],
  PARCEL: ['PARCELS', 'DOCUMENTS'],
  SHOPPING: ['SHOPPING'],
  BUILDING: ['CONSTRUCTION_MATERIALS'],
  FARM: ['FRESH_PRODUCE', 'AGRICULTURAL'],
  COLD: ['FISH_SEAFOOD', 'FROZEN'],
  GOODS: ['OTHER', 'FOOD_DRY', 'TEXTILES', 'MACHINERY'],
};
export const PURPOSE_UNIT: Record<CargoPurpose, QuantityUnit> = { MOVING: 'OTHER', FURNITURE: 'PIECE', PARCEL: 'BOX', SHOPPING: 'BAG', BUILDING: 'BAG', FARM: 'CRATE', COLD: 'CRATE', GOODS: 'PALLET' };

/** Above this total weight a load no longer goes by motorcycle, so its size is needed to choose the vehicle. */
export const LIGHT_LOAD_MAX_KG = VEHICLE_CATEGORY_TYPICAL_MAX_KG.MOTORCYCLE;
/** Often light but large: the size is asked for at any weight. */
export const BULKY_CARGO_CATEGORIES = ['FURNITURE', 'APPLIANCES', 'MACHINERY'] as const satisfies readonly CargoCategory[];

/** Classes that come with very different bodies: the carrier has to say which one. */
export const BODY_REQUIRED_CATEGORIES = ['TRUCK', 'HEAVY_TRUCK', 'SEMI_TRAILER', 'SPECIALIZED_TRUCK'] as const satisfies readonly VehicleCategory[];

/** Documents that always have an end date: the form asks for it, so the carrier can be reminded. */
export const EXPIRING_DOCUMENT_TYPES = ['INSURANCE', 'TECHNICAL_INSPECTION', 'TRAILER_INSURANCE', 'TRAILER_TECHNICAL_INSPECTION'] as const satisfies readonly VehicleDocumentType[];
export const DOCUMENT_REMINDER_DAYS = 30;

export const MAX_CARGO_ITEMS = 20;
export const MAX_REQUEST_PHOTOS = 8;
export const MAX_REQUEST_VIDEOS = 1;
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 30 * 1024 * 1024;
export const VIDEO_MAX_SECONDS = 30;
export const MAX_FLEXIBLE_DAYS = 7;

/** Rough bounding box of Morocco including the southern provinces (launch is domestic only). */
export const MOROCCO_BOUNDS = { minLat: 20.7, maxLat: 36.0, minLng: -17.2, maxLng: -0.9 } as const;

// ---------------------------------------------------------------------------
// Phase 4 — trips, offers, bookings
// ---------------------------------------------------------------------------

/** Cities a trip can pass through between its origin and its destination. */
export const MAX_TRIP_STOPS = 12;

/** How far (km) from the route or from the vehicle a pickup or drop-off may be. */
export const DEFAULT_DETOUR_KM = 30;
export const MAX_DETOUR_KM = 100;
export const DETOUR_CHOICES_KM = [10, 20, 30, 50, 100] as const;

/**
 * Where a carrier works without announcing anything: a city and the distance around it. The distances are a fixed list,
 * so nobody can narrow them down to find an address.
 */
export const WORK_AREA_RADII_KM = [5, 10, 20, 30, 50] as const;
export const DEFAULT_WORK_AREA_KM = 20;
export const MAX_WORK_AREA_KM = WORK_AREA_RADII_KM[WORK_AREA_RADII_KM.length - 1]!;
export const MAX_WORK_AREAS = 10;
/** Beyond this, new requests are still listed but no longer announced one by one. */
export const MAX_AREA_ALERTS_PER_DAY = 20;

/** DEPARTED = on the road, no longer offered to customers. */
export const TRIP_STATUSES = ['OPEN', 'DEPARTED', 'CANCELLED', 'COMPLETED'] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];

/** "Available now": how long the vehicle stays visible unless the carrier extends or ends it. */
export const DEFAULT_AVAILABILITY_HOURS = 24;
export const MAX_AVAILABILITY_HOURS = 168;
export const AVAILABILITY_HOURS = [6, 12, 24, 48, 72] as const;
/** How many days ahead a vehicle can be announced as free. Beyond that it is a planned trip. */
export const MAX_AVAILABILITY_LEAD_DAYS = 7;
/** The position given by the phone must be near the chosen city. */
export const MAX_CITY_POSITION_KM = 100;

export const OFFER_STATUSES = ['PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'CLOSED'] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

/** Every change to an offer is a new event; the negotiation history is never rewritten. */
export const OFFER_EVENT_TYPES = ['CREATED', 'REVISED', 'COUNTERED', 'WITHDRAWN', 'REJECTED', 'ACCEPTED', 'CLOSED'] as const;
export type OfferEventType = (typeof OFFER_EVENT_TYPES)[number];

/** Spec §10. Direct payment between customer and carrier in the MVP: the platform never claims to have received money. */
export const PAYMENT_STATUSES = ['NOT_REQUIRED', 'PENDING', 'PAID', 'FAILED', 'REFUNDED', 'DISPUTED', 'CASH_REPORTED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CURRENCY = 'MAD' as const;
/** Money is integer centimes. 10,000,000 MAD upper bound keeps values far from int32 limits. */
export const MAX_PRICE_CENTIMES = 1_000_000_000;
export const MIN_PRICE_CENTIMES = 100;
export const OFFER_VALIDITY_HOURS = [24, 48, 72, 168] as const;
export const MAX_OFFER_VALIDITY_HOURS = 336;
export const DEFAULT_OFFER_VALIDITY_HOURS = 48;

// ---------------------------------------------------------------------------
// Phase 6: voice notes
// ---------------------------------------------------------------------------

export const VOICE_PURPOSES = ['REQUEST', 'TRIP'] as const;
export type VoicePurpose = (typeof VOICE_PURPOSES)[number];
export const VOICE_NOTE_STATUSES = ['PENDING', 'CONFIRMED', 'DISCARDED'] as const;
export type VoiceNoteStatus = (typeof VOICE_NOTE_STATUSES)[number];
/** About two minutes of Opus/AAC speech. */
export const AUDIO_MAX_BYTES = 3 * 1024 * 1024;
export const AUDIO_MAX_SECONDS = 120;
export const VOICE_TRANSCRIPT_MAX = 2000;

// ---------------------------------------------------------------------------
// Conversation between the customer and one carrier, and password recovery
// ---------------------------------------------------------------------------
export const MESSAGE_MAX = 1000;
/** Per person, all conversations together. */
export const MAX_MESSAGES_PER_MINUTE = 12;
/** Before a booking, one side cannot write more than this without an answer from the other. */
export const MAX_UNANSWERED_MESSAGES = 5;
/** A finished or cancelled transport can still be discussed this long (forgotten object, invoice…). */
export const CHAT_OPEN_DAYS_AFTER_END = 7;
export const MESSAGE_REPORT_REASONS = ['ABUSE', 'FRAUD', 'SPAM', 'OTHER'] as const;
export type MessageReportReason = (typeof MESSAGE_REPORT_REASONS)[number];
/** One-time code given by an administrator to someone who forgot their password. */
export const RESET_CODE_DIGITS = 8;
export const RESET_CODE_MINUTES = 30;
export const RESET_CODE_ATTEMPTS = 5;

// ---------------------------------------------------------------------------
// Phase 7: delivery, disputes, ratings, notifications
// ---------------------------------------------------------------------------

/** Statuses where the transport is under way (or about to be) and the booking can be acted on. */
export const ACTIVE_BOOKING_STATUSES = ['BOOKED', 'PICKUP_PENDING', 'IN_TRANSIT', 'DELIVERED_PENDING_CONFIRMATION'] as const satisfies readonly RequestStatus[];
/** After pickup, a booking can no longer be cancelled; problems go through a dispute. */
export const CANCELLABLE_BOOKING_STATUSES = ['BOOKED', 'PICKUP_PENDING'] as const satisfies readonly RequestStatus[];
export const DISPUTE_REASONS = ['DAMAGED', 'MISSING_ITEMS', 'NOT_DELIVERED', 'LATE', 'NO_SHOW', 'PRICE_CHANGE', 'PAYMENT', 'BEHAVIOUR', 'OTHER'] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];
export const DISPUTE_STATUSES = ['OPEN', 'RESOLVED'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];
export const DISPUTE_OUTCOMES = ['COMPLETED', 'CANCELLED'] as const;
export type DisputeOutcome = (typeof DISPUTE_OUTCOMES)[number];
export const MAX_DISPUTE_PHOTOS_PER_USER = 5;
export const PAYMENT_METHODS = ['CASH', 'TRANSFER', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const NOTIFICATION_TYPES = [
  'offer.received',
  'offer.revised',
  'offer.countered',
  'offer.rejected',
  'offer.withdrawn',
  'offer.accepted',
  'booking.pickup_started',
  'booking.picked_up',
  'booking.delivered',
  'booking.completed',
  'booking.cancelled',
  'booking.payment_reported',
  'dispute.opened',
  'dispute.resolved',
  'review.received',
  'cargo.match',
  'cargo.nearby',
  'message.received',
  'account.password_changed',
  'document.expiring',
  'document.expired',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
