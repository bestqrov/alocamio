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
