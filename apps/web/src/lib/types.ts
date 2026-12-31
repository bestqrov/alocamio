import type { DisputeReason, MessageReportReason } from '@alocamio/shared/constants';
import type { CargoCategory, LoadingResponsibility, MovingKind, MovingSize, QuantityUnit, RequestStatus, VehicleCategory as VC } from '@alocamio/shared/constants';
import type { FitNote, PublishProblem } from '@alocamio/shared/rules';
import type { CompanyMemberRole, ServiceType, VehicleBodyType, VehicleCategory, VehicleDocumentType, VerificationStatus } from '@alocamio/shared/constants';

export type VehicleStatus = 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED' | 'INACTIVE';

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface Vehicle {
  id: string;
  ownerUserId: string | null;
  companyId: string | null;
  assignedDriverId: string | null;
  category: VehicleCategory;
  plateNumber: string;
  make: string | null;
  model: string | null;
  year: number | null;
  maxWeightKg: number;
  grossWeightKg: number | null;
  bodyType: VehicleBodyType | null;
  trailerPlate: string | null;
  cargoLengthCm: number | null;
  cargoWidthCm: number | null;
  cargoHeightCm: number | null;
  refrigerated: boolean;
  offersMoving: boolean;
  minTempC: number | null;
  maxTempC: number | null;
  status: VehicleStatus;
  rejectionReason: string | null;
}

export interface VehicleDoc {
  id: string;
  type: VehicleDocumentType;
  mimeType: string;
  sizeBytes: number;
  expiresOn: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectionReason: string | null;
  createdAt: string;
}

export interface CarrierProfile {
  displayName: string | null;
  baseCity: string;
  bio: string | null;
  whatsappPhone: string | null;
  status: VerificationStatus;
  rejectionReason: string | null;
}

export interface Company {
  id: string;
  legalName: string;
  tradeName: string | null;
  ice: string | null;
  city: string;
  phone: string;
  status: VerificationStatus;
  rejectionReason: string | null;
  myRole: CompanyMemberRole;
}

export interface Member {
  id: string;
  role: CompanyMemberRole;
  status: 'INVITED' | 'ACTIVE';
  user: { id: string; fullName: string };
}

export interface Invitation {
  id: string;
  role: CompanyMemberRole;
  company: { id: string; legalName: string; tradeName: string | null; city: string };
}

// Phase 3 — requests

export interface City {
  id: number;
  slug: string;
  nameAr: string;
  nameFr: string;
}

/** A city as listed for selection, with the services open from it. */
export interface CityOption extends City {
  zone: string;
  lat: number;
  lng: number;
  services: ServiceType[];
}

/** Where a carrier works without announcing trips. */
export interface WorkArea {
  id: string;
  company: { id: string; name: string } | null;
  city: City;
  radiusKm: number;
  intercity: boolean;
  alerts: boolean;
}

export interface Moving {
  kind: MovingKind;
  size: MovingSize | null;
  volumeM3: number | null;
  pickupFloor: number | null;
  pickupElevator: boolean;
  dropoffFloor: number | null;
  dropoffElevator: boolean;
  helpers: number;
  packing: boolean;
  dismantling: boolean;
}

export interface RequestItem {
  position: number;
  category: CargoCategory;
  description: string;
  quantity: number;
  quantityUnit: QuantityUnit;
  weightKg: number;
  weightIsEstimate: boolean;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  dimensionsAreEstimate: boolean;
  fragile: boolean;
  specialHandling: string | null;
  requiresRefrigeration: boolean;
  minTempC: number | null;
  maxTempC: number | null;
}

export interface RequestMedia {
  id: string;
  kind: 'PHOTO' | 'VIDEO' | 'AUDIO';
  mimeType: string;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  url: string;
  thumbUrl: string | null;
}

export interface Fit {
  vehicleId: string;
  plateNumber: string;
  category: VC;
  loadPercent: number;
  notes: FitNote[];
}

interface RequestCommon {
  id: string;
  status: RequestStatus;
  serviceType: ServiceType | null;
  pickupCity: City | null;
  dropoffCity: City | null;
  pickupDate: string | null;
  pickupTimeFrom: string | null;
  pickupTimeTo: string | null;
  flexibleDays: number;
  preferredVehicleCategory: VC | null;
  needsLoading: boolean;
  needsUnloading: boolean;
  loadingBy: LoadingResponsibility | null;
  notes: string | null;
  totalWeightKg: number;
  distanceKm: number | null;
  publishedAt: string | null;
  items: RequestItem[];
  moving: Moving | null;
  media: RequestMedia[];
}

export interface OwnerRequest extends RequestCommon {
  view: 'owner';
  estimate?: Estimate | null;
  pickupCityId: number | null;
  pickupAddress: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  dropoffCityId: number | null;
  dropoffAddress: string | null;
  dropoffLat: number | null;
  dropoffLng: number | null;
  declaresRestrictedGoods: boolean;
  cancelledAt: string | null;
  cancelReason: string | null;
  problems: PublishProblem[];
}

export interface CarrierRequest extends RequestCommon {
  view: 'carrier';
  estimate?: Estimate | null;
  fits: Fit[];
}

export type RequestView = OwnerRequest | CarrierRequest;

export interface RequestSummary {
  id: string;
  status: RequestStatus;
  pickupCity: City | null;
  dropoffCity: City | null;
  pickupDate: string | null;
  totalWeightKg: number;
  itemCount: number;
  mediaCount: number;
  createdAt: string;
}

export interface FeedItem extends Omit<RequestCommon, 'media'> {
  mediaCount: number;
  fits: Fit[];
}

export interface Feed extends Page<FeedItem> {
  eligible: boolean;
}

// Phase 4 — trips, offers, bookings
export interface Trip {
  id: string;
  status: 'OPEN' | 'DEPARTED' | 'CANCELLED' | 'COMPLETED';
  /** Open, but its departure has passed: customers no longer see it. */
  expired: boolean;
  origin: City;
  destination: City;
  /** Cities passed through, in order. */
  via: City[];
  departureDate: string;
  flexibleDays: number;
  departureTimeFrom: string | null;
  departureTimeTo: string | null;
  capacityKg: number;
  reservedKg: number;
  availableKg: number;
  acceptedCategories: CargoCategory[];
  isReturn: boolean;
  /** Null = the platform's default. */
  maxDetourKm: number | null;
  acceptsAlongRoute: boolean;
  returnOfId: string | null;
  returnTripId: string | null;
  notes: string | null;
  cancelReason: string | null;
  vehicle: { id: string; category: VC; plateNumber: string; maxWeightKg: number; refrigerated: boolean };
}

/** A vehicle announced as free now, or from a given time. */
export interface Availability {
  id: string;
  status: 'ACTIVE' | 'ENDED';
  city: City;
  hasPosition: boolean;
  /** Null = anywhere. */
  destination: City | null;
  via: City[];
  maxDetourKm: number;
  capacityKg: number;
  reservedKg: number;
  availableKg: number;
  acceptedCategories: CargoCategory[];
  availableFrom: string;
  availableUntil: string;
  notes: string | null;
  vehicle: Trip['vehicle'];
}

export interface ReturnSuggestion {
  vehicleId: string;
  origin: City;
  destination: City;
  earliestDate: string;
  departureDate: string;
  capacityKg: number;
}

export interface ServiceZone {
  zone: string;
  cities: City[];
  services: ServiceType[];
}

export type OfferStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN' | 'EXPIRED' | 'CLOSED';

export interface OfferEventView {
  type: 'CREATED' | 'REVISED' | 'COUNTERED' | 'WITHDRAWN' | 'REJECTED' | 'ACCEPTED' | 'CLOSED';
  by: 'customer' | 'carrier';
  priceCentimes: number | null;
  message: string | null;
  createdAt: string;
}

export interface OfferView {
  id: string;
  /** Customer view only: the offering party's rating from completed transports. */
  rating?: { average: number | null; count: number };
  status: OfferStatus;
  priceCentimes: number;
  currency: 'MAD';
  includesLoading: boolean;
  includesUnloading: boolean;
  includesTolls: boolean;
  extraServices: string | null;
  notes: string | null;
  validUntil: string;
  counterPriceCentimes: number | null;
  createdAt: string;
  /** Sent back on acceptance, so only the offer as displayed can be accepted. */
  updatedAt: string;
  carrier: { kind: 'carrier' | 'company'; name: string; verified: boolean };
  vehicle: { id?: string; category: VC; maxWeightKg: number; refrigerated: boolean; plateNumber?: string };
  trip: { id?: string; isReturn: boolean; departureDate: string; origin?: City; destination?: City } | null;
  availableNow: boolean;
  events: OfferEventView[];
  request?: { id: string; status: RequestStatus; pickupCity: City | null; dropoffCity: City | null; pickupDate: string | null; totalWeightKg: number };
}

export interface Unread {
  total: number;
  byOffer: Record<string, number>;
}

export interface ChatMessage {
  id: string;
  side: 'CUSTOMER' | 'CARRIER';
  mine: boolean;
  text: string | null;
  redacted: boolean;
  audio: { durationSec: number | null } | null;
  createdAt: string;
}

export interface ConversationHead {
  offerId: string;
  requestId: string;
  bookingId: string | null;
  as: 'CUSTOMER' | 'CARRIER';
  counterpart: string | null;
  pickupCity: City | null;
  dropoffCity: City | null;
  pickupDate: string | null;
  priceCentimes: number;
  vehicleCategory: VC;
  canWrite: boolean;
  contactsAllowed: boolean;
}

export interface Conversation extends ConversationHead {
  reported: boolean;
  retentionDays: number;
  items: ChatMessage[];
  hasMore: boolean;
}

export type ConversationRow = ConversationHead & { last: ChatMessage; unread: number };

export interface MessageReportRow {
  id: string;
  reason: MessageReportReason;
  note: string | null;
  side: 'CUSTOMER' | 'CARRIER';
  reporter: string;
  createdAt: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
}

export interface MessageReportDetail extends Omit<MessageReportRow, 'reporter'> {
  requestId: string;
  bookingId: string | null;
  messages: (ChatMessage & { senderId: string; sender: string })[];
}

export interface OfferList {
  view: 'customer' | 'carrier';
  items: OfferView[];
}

export interface BookingView {
  id: string;
  offerId: string;
  as: 'customer' | 'carrier' | 'driver' | 'staff';
  paymentMethod: 'CASH' | 'TRANSFER' | 'OTHER' | null;
  paymentReportedAt: string | null;
  pickupStartedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  deliveryNote: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  cancelledBy: 'customer' | 'carrier' | 'platform' | null;
  timeline: { from: RequestStatus | null; to: RequestStatus; reason: string | null; at: string; by: 'customer' | 'carrier' | 'platform' }[];
  reviews: { byCustomer: ReviewView | null; byCarrier: ReviewView | null };
  disputes: { id: string; status: 'OPEN' | 'RESOLVED'; reason: DisputeReason; outcome: RequestStatus | null; openedBySide: 'CUSTOMER' | 'CARRIER'; createdAt: string }[];
  agreedPriceCentimes: number;
  currency: 'MAD';
  paymentStatus: 'NOT_REQUIRED' | 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED' | 'DISPUTED' | 'CASH_REPORTED';
  createdAt: string;
  offer: { includesLoading: boolean; includesUnloading: boolean; includesTolls: boolean; extraServices: string | null; notes: string | null };
  request: Omit<OwnerRequest, 'view' | 'media' | 'problems' | 'declaresRestrictedGoods' | 'cancelledAt' | 'cancelReason' | 'pickupCityId' | 'dropoffCityId' | 'preferredVehicleCategory' | 'publishedAt'>;
  vehicle: { id: string; category: VC; plateNumber: string; make: string | null; model: string | null; refrigerated: boolean };
  carrier: { kind: 'carrier' | 'company'; name: string; phone: string | null; verified: boolean };
  customer: { name: string; phone: string | null };
}

export interface BookingSummary {
  id: string;
  as: 'customer' | 'carrier' | 'driver' | 'staff';
  agreedPriceCentimes: number;
  status: RequestStatus;
  pickupCity: City | null;
  dropoffCity: City | null;
  pickupDate: string | null;
  counterpart: string;
  createdAt: string;
}

// Phase 5 — pricing & matching
export type EstimateFactor =
  | { code: 'distance'; roadKm: number; straightKm: number }
  | { code: 'vehicle_category'; category: VC; suggested: boolean }
  | { code: 'refrigeration' | 'fragile' | 'special_handling' | 'cargo_category' | 'urgent'; percent: number }
  | { code: 'loading' | 'unloading'; centimes: number }
  | { code: 'minimum_fare' | 'tolls_not_included' | 'moving_extras_not_included' };

export interface Estimate {
  available: boolean;
  reason?: 'no_pricing_rules' | 'distance_unknown' | 'no_vehicle_class' | 'category_not_priced' | 'weight_unknown' | null;
  suggestedCentimes?: number | null;
  minCentimes?: number | null;
  maxCentimes?: number | null;
  factors?: EstimateFactor[] | null;
  pricingVersion?: number | null;
}

export type MatchReason =
  | { code: 'on_route'; pickupOffKm: number; dropoffOffKm: number }
  | { code: 'near_pickup'; pickupOffKm: number }
  | { code: 'capacity_available'; availableKg: number; loadKg: number }
  | { code: 'vehicle_fits'; notes: FitNote[] }
  | { code: 'dates_compatible' | 'category_accepted' | 'return_trip' };

interface RequestMatchBase {
  id: string;
  carrier: { kind: 'carrier' | 'company'; name: string; verified: boolean };
  vehicle: { category: VC; refrigerated: boolean };
  origin: City;
  isReturn: boolean;
  reasons: MatchReason[];
}

export type RequestMatch = RequestMatchBase &
  ({ kind: 'trip'; destination: City; departureDate: string; flexibleDays: number } | { kind: 'availability'; destination: City | null; availableFrom: string; availableUntil: string });

export interface TripMatch {
  request: FeedItem;
  reasons: MatchReason[];
}

export interface VoiceField<T> {
  value: T;
  confidence: 'high' | 'low';
}

export interface VoiceExtraction {
  intent: VoiceField<'request' | 'trip'> | null;
  pickupCity: VoiceField<string> | null;
  dropoffCity: VoiceField<string> | null;
  cities: string[];
  date: VoiceField<string> | null;
  weightKg: VoiceField<number> | null;
  vehicleCategory: VoiceField<VehicleCategory> | null;
  cargoCategories: CargoCategory[];
  isReturn: boolean;
  vehicleEmpty: boolean;
  unclear: string[];
}

export interface VoiceNote {
  id: string;
  purpose: 'REQUEST' | 'TRIP';
  status: 'PENDING' | 'CONFIRMED' | 'DISCARDED';
  transcript: string | null;
  transcriptSource: 'STT' | 'TYPED' | 'EDITED' | null;
  extraction: VoiceExtraction | null;
  hasAudio: boolean;
  durationSec: number | null;
  audioDeleteBy: string | null;
  sttAvailable: boolean;
  requestId: string | null;
  tripId: string | null;
}

export interface VoiceConfig {
  sttAvailable: boolean;
  audioRetentionHours: number;
  maxSeconds: number;
  maxBytes: number;
}

// Phase 7: delivery, disputes, ratings, notifications, admin

export interface ReviewView {
  authorSide: 'CUSTOMER' | 'CARRIER';
  rating: number;
  comment: string | null;
  createdAt: string;
}

export interface DisputeView {
  id: string;
  bookingId: string;
  openedBySide: 'CUSTOMER' | 'CARRIER';
  openedByMe: boolean;
  reason: DisputeReason;
  description: string;
  previousStatus: RequestStatus;
  status: 'OPEN' | 'RESOLVED';
  outcome: RequestStatus | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  attachments: { id: string; mine: boolean; url: string; createdAt: string }[];
}

export interface NotificationItem {
  id: string;
  type: string;
  data: Record<string, string | number | boolean | null>;
  readAt: string | null;
  createdAt: string;
}

export interface AdminStats {
  users: { total: number; byRole: Record<string, number> };
  requests: Record<string, number>;
  offers: Record<string, number>;
  bookings: { total: number; completed: number; completedValueCentimes: number };
  payments: Record<string, number>;
  disputes: Record<string, number>;
  pilot: { publishedRequests: number; withOffer: number; avgHoursToFirstOffer: number | null };
  pendingVerifications: { carriers: number; companies: number; vehicles: number; vehicleDocuments: number; accountDocuments: number };
}

export interface AdminDisputeRow {
  id: string;
  bookingId: string;
  reason: DisputeReason;
  status: 'OPEN' | 'RESOLVED';
  outcome: RequestStatus | null;
  openedBySide: 'CUSTOMER' | 'CARRIER';
  createdAt: string;
  route: { from: City | null; to: City | null };
  agreedPriceCentimes: number;
}

export interface AdminBookingRow {
  id: string;
  status: RequestStatus;
  route: { from: City | null; to: City | null };
  pickupDate: string | null;
  agreedPriceCentimes: number;
  paymentStatus: BookingView['paymentStatus'];
  customer: string;
  carrier: string;
  createdAt: string;
}
