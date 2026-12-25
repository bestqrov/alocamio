// Zod-free business rules, safe to import in the browser via "@alocamio/shared/rules".
import type { RequestDraft } from './requests';

export type PublishProblem =
  | 'pickup_city_required'
  | 'dropoff_city_required'
  | 'pickup_date_required'
  | 'pickup_date_in_past'
  | 'items_required'
  | 'restricted_goods_not_supported'
  | 'loading_responsibility_required';

/** What still prevents publishing. `today` is the Morocco-local date (YYYY-MM-DD). Empty = publishable. */
export function publishProblems(d: Partial<RequestDraft>, today: string): PublishProblem[] {
  const p: PublishProblem[] = [];
  if (!d.pickupCityId) p.push('pickup_city_required');
  if (!d.dropoffCityId) p.push('dropoff_city_required');
  if (!d.pickupDate) p.push('pickup_date_required');
  else if (d.pickupDate < today) p.push('pickup_date_in_past');
  if (!d.items || d.items.length === 0) p.push('items_required');
  if (d.declaresRestrictedGoods) p.push('restricted_goods_not_supported');
  if ((d.needsLoading || d.needsUnloading) && !d.loadingBy) p.push('loading_responsibility_required');
  return p;
}

/** Today's date in Morocco (Africa/Casablanca), as YYYY-MM-DD. */
export function moroccoToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// ---------------------------------------------------------------------------
// Cargo fit — can this vehicle carry this load? Used by the carrier feed (Phase 3),
// offer validation (Phase 4) and matching (Phase 5). Never relaxes declared values.
// ---------------------------------------------------------------------------

export interface FitVehicle {
  status: string;
  category: string;
  maxWeightKg: number;
  cargoLengthCm?: number | null;
  cargoWidthCm?: number | null;
  cargoHeightCm?: number | null;
  refrigerated: boolean;
  minTempC?: number | null;
  maxTempC?: number | null;
}

export interface FitItem {
  weightKg: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  requiresRefrigeration: boolean;
  minTempC?: number | null;
  maxTempC?: number | null;
}

export interface FitLoad {
  preferredVehicleCategory?: string | null;
  items: readonly FitItem[];
}

export type FitProblem =
  | 'vehicle_not_verified'
  | 'over_capacity_weight'
  | 'refrigeration_required'
  | 'temperature_not_supported'
  | 'temperature_conflict'
  | 'item_too_large'
  | 'category_mismatch';

export type FitNote = 'weight_within_capacity' | 'refrigerated' | 'category_match' | 'dimensions_fit' | 'dimensions_unverified';

export interface FitResult {
  fits: boolean;
  problems: FitProblem[];
  /** Why it fits — shown to the user so a match is never a black box. */
  notes: FitNote[];
  totalWeightKg: number;
  /** Share of the vehicle's payload used, 0–100+ (rounded). */
  loadPercent: number;
}

const sortedDims = (l?: number | null, w?: number | null, h?: number | null): number[] | null =>
  l != null && w != null && h != null ? [l, w, h].sort((a, b) => b - a) : null;

export function cargoFit(vehicle: FitVehicle, load: FitLoad): FitResult {
  const problems: FitProblem[] = [];
  const notes: FitNote[] = [];
  const totalWeightKg = load.items.reduce((s, i) => s + i.weightKg, 0);

  if (vehicle.status !== 'VERIFIED') problems.push('vehicle_not_verified');

  if (totalWeightKg > vehicle.maxWeightKg) problems.push('over_capacity_weight');
  else notes.push('weight_within_capacity');

  const cold = load.items.filter((i) => i.requiresRefrigeration);
  if (cold.length) {
    if (!vehicle.refrigerated) problems.push('refrigeration_required');
    else {
      notes.push('refrigerated');
      // One temperature must satisfy every chilled item and be reachable by the vehicle.
      let lo = -Infinity;
      let hi = Infinity;
      for (const i of cold) {
        if (i.minTempC != null) lo = Math.max(lo, i.minTempC);
        if (i.maxTempC != null) hi = Math.min(hi, i.maxTempC);
      }
      if (lo > hi) problems.push('temperature_conflict');
      else if (lo !== -Infinity || hi !== Infinity) {
        const vLo = vehicle.minTempC ?? null;
        const vHi = vehicle.maxTempC ?? null;
        if (vLo == null || vHi == null || Math.max(lo, vLo) > Math.min(hi, vHi)) problems.push('temperature_not_supported');
      }
    }
  }

  const box = sortedDims(vehicle.cargoLengthCm, vehicle.cargoWidthCm, vehicle.cargoHeightCm);
  const measured = load.items.map((i) => sortedDims(i.lengthCm, i.widthCm, i.heightCm)).filter((d): d is number[] => d !== null);
  if (measured.length) {
    if (!box) notes.push('dimensions_unverified');
    else if (measured.some((d) => d.some((v, k) => v > box[k]!))) problems.push('item_too_large');
    else notes.push('dimensions_fit');
  }

  if (load.preferredVehicleCategory) {
    if (load.preferredVehicleCategory !== vehicle.category) problems.push('category_mismatch');
    else notes.push('category_match');
  }

  return {
    fits: problems.length === 0,
    problems,
    notes,
    totalWeightKg,
    loadPercent: vehicle.maxWeightKg > 0 ? Math.round((totalWeightKg / vehicle.maxWeightKg) * 100) : 0,
  };
}

const PHONE_LIKE = /(?:\+|00)?\d[\d\s.\-()]{7,}\d/g;
const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/g;

/** Hides phone numbers and e-mails in free text shown to carriers before a booking exists. */
export function redactContacts(text: string): string {
  return text.replace(EMAIL_LIKE, '•••').replace(PHONE_LIKE, (m) => (m.replace(/\D/g, '').length >= 8 ? '•••' : m));
}

// ---------------------------------------------------------------------------
// Money (integer centimes, MAD) and trip compatibility
// ---------------------------------------------------------------------------

/** "1 250,50" / "1250.5" / "1250" → 125050. Returns null for anything that is not a plain positive amount. */
export function madToCentimes(input: string): number | null {
  const s = input.replace(/[\s\u00a0\u202f]/g, '').replace(/(mad|dh|درهم)$/i, '');
  const m = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

export function formatMad(centimes: number, locale: 'ar' | 'fr' = 'fr'): string {
  const n = new Intl.NumberFormat(locale === 'ar' ? 'ar-MA' : 'fr-FR', { minimumFractionDigits: centimes % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(centimes / 100);
  return locale === 'ar' ? `${n} درهم` : `${n} MAD`;
}

const day = (s: string) => Math.round(Date.parse(`${s}T00:00:00Z`) / 86_400_000);

/** Do two flexible date windows (date ± days) overlap? */
export function datesOverlap(a: string, aFlex: number, b: string, bFlex: number): boolean {
  return Math.abs(day(a) - day(b)) <= aFlex + bFlex;
}

export type TripProblem = 'trip_not_open' | 'trip_capacity_exceeded' | 'trip_category_not_accepted' | 'trip_date_mismatch';

export interface TripLike {
  status: string;
  departureDate: string;
  flexibleDays: number;
  capacityKg: number;
  reservedKg: number;
  acceptedCategories: readonly string[];
}

/** Can this load ride on this trip? Route closeness is checked separately (Phase 5 matching). */
export function tripProblems(trip: TripLike, load: { pickupDate: string; flexibleDays: number; totalWeightKg: number; categories: readonly string[] }): TripProblem[] {
  const p: TripProblem[] = [];
  if (trip.status !== 'OPEN') p.push('trip_not_open');
  if (trip.reservedKg + load.totalWeightKg > trip.capacityKg) p.push('trip_capacity_exceeded');
  if (trip.acceptedCategories.length && load.categories.some((c) => !trip.acceptedCategories.includes(c))) p.push('trip_category_not_accepted');
  if (!datesOverlap(trip.departureDate, trip.flexibleDays, load.pickupDate, load.flexibleDays)) p.push('trip_date_mismatch');
  return p;
}
