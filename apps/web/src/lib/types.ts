import type { CargoCategory, LoadingResponsibility, QuantityUnit, RequestStatus, VehicleCategory as VC } from '@alocamio/shared/constants';
import type { FitNote, PublishProblem } from '@alocamio/shared/rules';
import type { CompanyMemberRole, VehicleCategory, VehicleDocumentType, VerificationStatus } from '@alocamio/shared/constants';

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
  cargoLengthCm: number | null;
  cargoWidthCm: number | null;
  cargoHeightCm: number | null;
  refrigerated: boolean;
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
  media: RequestMedia[];
}

export interface OwnerRequest extends RequestCommon {
  view: 'owner';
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
