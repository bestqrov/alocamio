// Zod-free business rules, safe to import in the browser via "@alocamio/shared/rules".
import {
  BODY_REQUIRED_CATEGORIES,
  BULKY_CARGO_CATEGORIES,
  DOCUMENT_REMINDER_DAYS,
  LIGHT_LOAD_MAX_KG,
  MAX_CITY_POSITION_KM,
  MOVING_KG_PER_M3,
  PURPOSE_CATEGORIES,
  VEHICLE_CATEGORY_TYPICAL_BOX_CM,
  VEHICLE_CATEGORY_TYPICAL_MAX_KG,
  type CargoPurpose,
  type ServiceType,
  type VehicleCategory,
  type VehicleDocumentType,
} from './constants';
import type { RequestDraft } from './requests';

export type PublishProblem =
  | 'pickup_city_required'
  | 'dropoff_city_required'
  | 'pickup_date_required'
  | 'pickup_date_in_past'
  | 'items_required'
  | 'dimensions_required'
  | 'moving_details_required'
  | 'moving_floors_required'
  | 'restricted_goods_not_supported'
  | 'loading_responsibility_required';

const includes = (list: readonly string[], x: string | null | undefined): boolean => x != null && list.includes(x);

/**
 * Must the customer give the size of one piece? Yes when the load needs more than a motorcycle, or is typically large.
 * Never for bags and loose goods, nor for a house move, where the size of one piece says nothing.
 */
export function needsDimensions(item: { category: string; quantityUnit: string }, load: { totalWeightKg: number; preferredVehicleCategory?: string | null }): boolean {
  if (item.category === 'MOVING' || item.quantityUnit === 'BAG' || item.quantityUnit === 'OTHER') return false;
  if (includes(BULKY_CARGO_CATEGORIES, item.category)) return true;
  return load.totalWeightKg > LIGHT_LOAD_MAX_KG || (!!load.preferredVehicleCategory && load.preferredVehicleCategory !== 'MOTORCYCLE');
}

/** The first answer of the form, read back from the cargo. */
export function purposeOf(category: string | null | undefined): CargoPurpose | null {
  return (Object.keys(PURPOSE_CATEGORIES) as CargoPurpose[]).find((k) => includes(PURPOSE_CATEGORIES[k], category)) ?? null;
}

/** The weight of a move, always an estimate drawn from its volume. */
export const movingWeightKg = (volumeM3: number): number => Math.max(1, Math.round(volumeM3 * MOVING_KG_PER_M3));

/** What still prevents publishing. `today` is the Morocco-local date (YYYY-MM-DD). Empty = publishable. */
export function publishProblems(d: Partial<RequestDraft>, today: string): PublishProblem[] {
  const p: PublishProblem[] = [];
  if (!d.pickupCityId) p.push('pickup_city_required');
  if (!d.dropoffCityId) p.push('dropoff_city_required');
  if (!d.pickupDate) p.push('pickup_date_required');
  else if (d.pickupDate < today) p.push('pickup_date_in_past');
  if (!d.items || d.items.length === 0) p.push('items_required');
  else {
    const load = { totalWeightKg: d.items.reduce((s, i) => s + (Number(i.weightKg) || 0), 0), preferredVehicleCategory: d.preferredVehicleCategory };
    if (d.items.some((i) => needsDimensions(i, load) && !sortedDims(i.lengthCm, i.widthCm, i.heightCm))) p.push('dimensions_required');
  }
  if (d.moving || d.items?.some((i) => i.category === 'MOVING')) {
    if (!d.moving?.volumeM3 || !d.items?.some((i) => i.category === 'MOVING')) p.push('moving_details_required');
    else if (d.moving.pickupFloor == null || d.moving.dropoffFloor == null) p.push('moving_floors_required');
  }
  if (d.declaresRestrictedGoods) p.push('restricted_goods_not_supported');
  if ((d.needsLoading || d.needsUnloading) && !d.loadingBy) p.push('loading_responsibility_required');
  return p;
}

/** Morocco has been on GMT all year since this moment (tz database 2026c-f). Node 20 and older phones still say GMT+1. */
const MOROCCO_GMT_SINCE = Date.UTC(2026, 8, 20, 2);

/** Today's date in Morocco, as YYYY-MM-DD. The same answer on the server and on every phone. */
export function moroccoToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: now.getTime() >= MOROCCO_GMT_SINCE ? 'UTC' : 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The time in Morocco, as HH:MM. */
export function moroccoTime(now = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: now.getTime() >= MOROCCO_GMT_SINCE ? 'UTC' : 'Africa/Casablanca', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
}

// ---------------------------------------------------------------------------
// Cargo fit — can this vehicle carry this load? Used by the carrier feed (Phase 3),
// offer validation (Phase 4) and matching (Phase 5). Never relaxes declared values.
// ---------------------------------------------------------------------------

export interface FitVehicle {
  status: string;
  category: string;
  maxWeightKg: number;
  bodyType?: string | null;
  /** The carrier does house and office moves with it. */
  offersMoving?: boolean;
  cargoLengthCm?: number | null;
  cargoWidthCm?: number | null;
  cargoHeightCm?: number | null;
  refrigerated: boolean;
  minTempC?: number | null;
  maxTempC?: number | null;
}

export interface FitItem {
  category?: string;
  quantityUnit?: string;
  /** Total weight of the line. */
  weightKg: number;
  /** Number of pieces; the dimensions below are those of one piece. */
  quantity?: number;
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
  /** Set for a house or office move, whose size is a volume. Older requests of that category have none. */
  moving?: { volumeM3: number | null } | null;
}

export type FitProblem =
  | 'vehicle_not_verified'
  | 'over_capacity_weight'
  | 'refrigeration_required'
  | 'temperature_not_supported'
  | 'temperature_conflict'
  | 'item_too_large'
  | 'over_capacity_volume'
  | 'category_mismatch'
  | 'body_not_suitable'
  | 'vehicle_dimensions_missing'
  | 'moving_not_offered';

export type FitNote = 'weight_within_capacity' | 'refrigerated' | 'category_match' | 'category_differs' | 'dimensions_fit' | 'dimensions_unverified' | 'body_unverified' | 'open_body' | 'volume_fits' | 'offers_moving';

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

const volume = (d: readonly number[]) => d[0]! * d[1]! * d[2]!;

/** Do the measured pieces go in this space? Only certain refusals: a piece is too long, or they are bigger than the space itself. */
function boxProblem(box: readonly number[], items: readonly Pick<FitItem, 'lengthCm' | 'widthCm' | 'heightCm' | 'quantity'>[], extraM3 = 0): 'item_too_large' | 'over_capacity_volume' | null {
  let total = extraM3 * 1_000_000;
  for (const i of items) {
    const dims = sortedDims(i.lengthCm, i.widthCm, i.heightCm);
    if (!dims) continue;
    if (dims.some((v, k) => v > box[k]!)) return 'item_too_large';
    total += volume(dims) * (i.quantity ?? 1);
  }
  return total > volume(box) ? 'over_capacity_volume' : null;
}

/** Bodies made for certain goods only. The others (closed, curtain-sided, flat, container) take general cargo. */
const BODY_ONLY_FOR: Partial<Record<string, readonly string[]>> = {
  TIPPER: ['CONSTRUCTION_MATERIALS', 'AGRICULTURAL', 'FRESH_PRODUCE', 'MACHINERY', 'OTHER'],
  LIVESTOCK: ['CONSTRUCTION_MATERIALS', 'AGRICULTURAL', 'MACHINERY', 'OTHER'],
  TANKER: ['AGRICULTURAL', 'OTHER'],
};
/** Rain, sun or dust damages these: worth a word when the vehicle is open. */
const NEEDS_COVER = ['MOVING', 'FURNITURE', 'APPLIANCES', 'FOOD_DRY', 'FRESH_PRODUCE', 'PARCELS', 'DOCUMENTS', 'SHOPPING', 'TEXTILES'];

function bodySuits(v: FitVehicle, item: FitItem, preferred: string | null | undefined): boolean {
  if (!item.category) return true;
  if (v.category === 'MOTORCYCLE') return item.category !== 'MOVING';
  // A tanker only takes loose goods, never pieces, boxes or pallets.
  if (v.bodyType === 'TANKER' && item.quantityUnit !== 'OTHER') return false;
  // Special equipment we know nothing about: only for who asks for it, or for cargo it may be made for.
  if (v.category === 'SPECIALIZED_TRUCK' && (!v.bodyType || v.bodyType === 'OTHER')) return preferred === 'SPECIALIZED_TRUCK' || item.category === 'MACHINERY' || item.category === 'OTHER';
  const only = v.bodyType ? BODY_ONLY_FOR[v.bodyType] : undefined;
  return !only || only.includes(item.category);
}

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
  const measured = load.items.filter((i) => sortedDims(i.lengthCm, i.widthCm, i.heightCm));
  // Sizes we were not given, where they matter. A bag has none worth asking.
  const movingM3 = load.moving?.volumeM3 ?? 0;
  const unmeasured = load.items.some((i) => i.category && i.quantityUnit !== 'BAG' && !(movingM3 && i.category === 'MOVING') && !measured.includes(i));
  if (measured.length || movingM3) {
    // Few motorcycles have a declared box: the usual one stands in for it.
    const space = box ?? (vehicle.category === 'MOTORCYCLE' ? VEHICLE_CATEGORY_TYPICAL_BOX_CM.MOTORCYCLE : null);
    const problem = space && boxProblem(space, measured, movingM3);
    if (!space) problems.push('vehicle_dimensions_missing');
    else if (problem) problems.push(problem);
    else notes.push(unmeasured ? 'dimensions_unverified' : measured.length ? 'dimensions_fit' : 'volume_fits');
  } else if (unmeasured) notes.push('dimensions_unverified');

  if (load.moving) {
    if (vehicle.offersMoving) notes.push('offers_moving');
    else problems.push('moving_not_offered');
  }

  if (load.items.some((i) => !bodySuits(vehicle, i, load.preferredVehicleCategory))) problems.push('body_not_suitable');
  else if (!vehicle.bodyType && includes(BODY_REQUIRED_CATEGORIES, vehicle.category)) notes.push('body_unverified');
  const open = vehicle.bodyType === 'FLATBED' || vehicle.bodyType === 'TIPPER' || (vehicle.category === 'PICKUP' && !vehicle.bodyType);
  if (open && load.items.some((i) => includes(NEEDS_COVER, i.category))) notes.push('open_body');

  // The preferred class is a wish, not a filter, except where it says what the cargo needs: cold, or special equipment.
  const preferred = load.preferredVehicleCategory;
  if (preferred === 'REFRIGERATED_TRUCK' && !vehicle.refrigerated) {
    if (!problems.includes('refrigeration_required')) problems.push('refrigeration_required');
  } else if (preferred === 'SPECIALIZED_TRUCK' && vehicle.category !== preferred) problems.push('category_mismatch');
  else if (preferred) notes.push(preferred === vehicle.category ? 'category_match' : 'category_differs');

  return {
    fits: problems.length === 0,
    problems,
    notes,
    totalWeightKg,
    loadPercent: vehicle.maxWeightKg > 0 ? Math.round((totalWeightKg / vehicle.maxWeightKg) * 100) : 0,
  };
}

/** ASCII and Arabic-Indic digits: a number typed on an Arabic keyboard must be hidden too. */
const PHONE_LIKE = /(?:\+|00)?[\d٠-٩][\d٠-٩\s.\-()]{7,}[\d٠-٩]/g;
const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/g;

/** Hides phone numbers and e-mails in free text shown to carriers before a booking exists. */
export function redactContacts(text: string): string {
  return text.replace(EMAIL_LIKE, '•••').replace(PHONE_LIKE, (m) => (m.replace(/[^\d٠-٩]/g, '').length >= 8 ? '•••' : m));
}

const DIGITS_ONLY = /^[+(]?[\d٠-٩][\d٠-٩\s.\-()]*$/;
const asciiDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, '');

/**
 * Text of a message sent before a booking. Besides redactContacts, a phone number cut into several messages is stopped
 * at the piece that would complete it. `previous`: the same sender's last messages, oldest first.
 * This raises the bar; numbers written out in words still get through, which is what reports are for.
 */
export function redactMessage(text: string, previous: readonly string[] = []): string {
  if (DIGITS_ONLY.test(text)) {
    let joined = asciiDigits(text);
    for (const p of [...previous].reverse()) {
      if (!DIGITS_ONLY.test(p)) break;
      joined = asciiDigits(p) + joined;
    }
    // Two prices in a row do not start like a Moroccan number.
    if (joined.length >= 8 && /(^|00)(0[5-8]|212)/.test(joined)) return '•••';
  }
  return redactContacts(text);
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

export type TripProblem = 'trip_not_open' | 'trip_capacity_exceeded' | 'trip_category_not_accepted' | 'trip_date_mismatch' | 'trip_time_mismatch';

export interface TripLike {
  status: string;
  departureDate: string;
  flexibleDays: number;
  departureTimeFrom?: string | null;
  departureTimeTo?: string | null;
  capacityKg: number;
  reservedKg: number;
  acceptedCategories: readonly string[];
}

export interface TimedLoad {
  pickupDate: string;
  flexibleDays: number;
  /** Hours (HH:MM) between which the cargo can be loaded. */
  pickupTimeFrom?: string | null;
  pickupTimeTo?: string | null;
}

const DAY_MIN = 1440;
const minutes = (hhmm: string | null | undefined, otherwise: number): number => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : otherwise);
const loadWindow = (l: TimedLoad) => ({ from: minutes(l.pickupTimeFrom, 0), to: minutes(l.pickupTimeTo, DAY_MIN - 1) });
/** A pickup this close to the origin is loaded before leaving. */
const AT_ORIGIN_KM = 30;

/**
 * True only when loading is certainly impossible: at the origin, the cargo is ready after the last departure; on the way,
 * the vehicle passes while loading is closed. The passing time is a wide range: from 100 km/h in a straight line to
 * 20 km/h with a two-hour stop.
 */
function missesLoading(trip: TripLike, load: TimedLoad & { kmFromOrigin?: number | null }): boolean {
  if (!load.pickupTimeFrom && !load.pickupTimeTo) return false;
  const window = loadWindow(load);
  const leavesFrom = minutes(trip.departureTimeFrom, 0);
  const leavesTo = minutes(trip.departureTimeTo, DAY_MIN - 1);
  const km = load.kmFromOrigin ?? 0;
  const [tripDay, loadDay] = [day(trip.departureDate), day(load.pickupDate)];
  for (let d = tripDay - trip.flexibleDays; d <= tripDay + trip.flexibleDays; d++) {
    for (let e = loadDay - load.flexibleDays; e <= loadDay + load.flexibleDays; e++) {
      if (km <= AT_ORIGIN_KM) {
        // Loaded the same day before leaving, or the day before.
        if (e === d - 1 || (e === d && window.from <= leavesTo)) return false;
      } else {
        const earliest = d * DAY_MIN + leavesFrom + (km / 100) * 60;
        const latest = d * DAY_MIN + leavesTo + (km / 20) * 60 + 120;
        if (e * DAY_MIN + window.from <= latest && e * DAY_MIN + window.to >= earliest) return false;
      }
    }
  }
  return true;
}

/** Can this load ride on this trip? Route closeness is checked separately (Phase 5 matching). */
export function tripProblems(trip: TripLike, load: TimedLoad & { totalWeightKg: number; categories: readonly string[]; kmFromOrigin?: number | null }): TripProblem[] {
  const p: TripProblem[] = [];
  if (trip.status !== 'OPEN') p.push('trip_not_open');
  if (trip.reservedKg + load.totalWeightKg > trip.capacityKg) p.push('trip_capacity_exceeded');
  if (trip.acceptedCategories.length && load.categories.some((c) => !trip.acceptedCategories.includes(c))) p.push('trip_category_not_accepted');
  if (!datesOverlap(trip.departureDate, trip.flexibleDays, load.pickupDate, load.flexibleDays)) p.push('trip_date_mismatch');
  else if (missesLoading(trip, load)) p.push('trip_time_mismatch');
  return p;
}

/** The last day the trip can leave is over, or that day's latest departure time has passed (Morocco time). */
export function tripExpired(trip: { departureDate: string; flexibleDays: number; departureTimeTo?: string | null }, now = new Date()): boolean {
  const left = day(trip.departureDate) + trip.flexibleDays - day(moroccoToday(now));
  return left < 0 || (left === 0 && !!trip.departureTimeTo && moroccoTime(now) > trip.departureTimeTo);
}

/** A load on board between two points of the route, as fractions of it (0 = origin, 1 = destination). */
export interface RouteLoad {
  from: number | null;
  to: number | null;
  kg: number;
}

/** Heaviest total on board at any point between `from` and `to`. A load without a usable segment counts for the whole route. */
export function peakLoad(loads: readonly RouteLoad[], from = 0, to = 1): number {
  const known = loads.map((l) => (l.from != null && l.to != null && l.from < l.to ? { from: l.from, to: l.to, kg: l.kg } : { from: 0, to: 1, kg: l.kg }));
  // The total only grows where something is loaded, so those points are enough.
  const points = [from, ...known.map((l) => l.from).filter((x) => x > from && x < to)];
  return Math.max(...points.map((x) => known.reduce((sum, l) => sum + (l.from <= x && x < l.to ? l.kg : 0), 0)));
}

export type AvailabilityProblem = 'availability_not_active' | 'availability_capacity_exceeded' | 'availability_category_not_accepted' | 'availability_date_mismatch' | 'availability_time_mismatch';

export interface AvailabilityLike {
  status: string;
  availableFrom: Date;
  availableUntil: Date;
  capacityKg: number;
  reservedKg: number;
  acceptedCategories: readonly string[];
}

/** Can this load go on a vehicle announced as free? Distance and route are checked separately (matching). */
export function availabilityProblems(a: AvailabilityLike, load: TimedLoad & { totalWeightKg: number; categories: readonly string[] }, now = new Date()): AvailabilityProblem[] {
  const p: AvailabilityProblem[] = [];
  if (a.status !== 'ACTIVE' || a.availableUntil <= now) p.push('availability_not_active');
  if (a.reservedKg + load.totalWeightKg > a.capacityKg) p.push('availability_capacity_exceeded');
  if (a.acceptedCategories.length && load.categories.some((c) => !a.acceptedCategories.includes(c))) p.push('availability_category_not_accepted');
  const start = a.availableFrom > now ? a.availableFrom : now;
  const first = day(moroccoToday(start));
  const pickup = day(load.pickupDate);
  if (pickup + load.flexibleDays < first || pickup - load.flexibleDays > day(moroccoToday(a.availableUntil))) p.push('availability_date_mismatch');
  else {
    // At least one possible day must have loading hours while the vehicle is free.
    const at = (d: Date) => day(moroccoToday(d)) * DAY_MIN + minutes(moroccoTime(d), 0);
    const window = loadWindow(load);
    const [freeFrom, freeUntil] = [at(start), at(a.availableUntil)];
    let possible = false;
    for (let e = pickup - load.flexibleDays; e <= pickup + load.flexibleDays; e++) possible ||= e * DAY_MIN + window.from <= freeUntil && e * DAY_MIN + window.to >= freeFrom;
    if (!possible) p.push('availability_time_mismatch');
  }
  return p;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

/** Straight-line distance in km. */
export function geoKm(a: GeoPoint, b: GeoPoint): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function nearestCity<C extends GeoPoint>(cities: readonly C[], at: GeoPoint): { city: C; km: number } | null {
  let best: { city: C; km: number } | null = null;
  for (const city of cities) {
    const km = geoKm(city, at);
    if (!best || km < best.km) best = { city, km };
  }
  return best;
}

/**
 * The city an exact place belongs to: the chosen one while the place is in its zone, else the nearest one. Keeps a pin in
 * Taroudant from being sold as a local delivery in Agadir. Null when no listed city is near.
 */
export function cityOfPlace<C extends GeoPoint & { zone: string }>(cities: readonly C[], chosen: C | null | undefined, at: GeoPoint): C | null {
  const near = nearestCity(cities, at);
  if (!near || near.km > MAX_CITY_POSITION_KM) return null;
  return chosen && chosen.zone === near.city.zone ? chosen : near.city;
}

export interface WorkAreaLike {
  city: GeoPoint;
  radiusKm: number;
  /** Also wants loads that leave for another city. */
  intercity: boolean;
}

/** Does a request start inside this work area? Local ones always count, intercity ones only if the carrier wants them. */
export const inWorkArea = (area: WorkAreaLike, r: { pickup: GeoPoint; serviceType: string | null }): boolean =>
  (area.intercity || r.serviceType !== 'INTERCITY') && geoKm(area.city, r.pickup) <= area.radiusKm;

// ---------------------------------------------------------------------------
// Reference price (spec §7). Rules-based and set by an admin. No market price is invented: without rules or
// without enough data the answer is "needs a carrier's offer". All arithmetic is integer centimes.
// ---------------------------------------------------------------------------

export interface CategoryRate {
  baseCentimes: number;
  perKmCentimes: number;
  minCentimes: number;
}

export interface PricingConfig {
  /** Road distance ≈ straight-line distance × roadFactor (no road routing in the MVP). */
  roadFactor: number;
  /** The shown range is suggested ± spreadPercent. */
  spreadPercent: number;
  categories: Partial<Record<string, CategoryRate>>;
  refrigerationPercent: number;
  fragilePercent: number;
  specialHandlingPercent: number;
  /** Extra percentage per cargo category (the highest one among the items applies). */
  cargoCategoryPercent: Partial<Record<string, number>>;
  loadingFeeCentimes: number;
  unloadingFeeCentimes: number;
  urgentPercent: number;
  /** A pickup within this many hours is "urgent". */
  urgentWithinHours: number;
}

/** What choosing a vehicle class needs to know about a line of cargo. */
export interface SizedItem {
  category: string;
  quantity?: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
}

export interface PriceInput {
  /** Volume of a house or office move. */
  movingM3?: number | null;
  /** Helpers, packing, dismantling or carrying up the stairs: agreed with the carrier, never priced here. */
  movingExtras?: boolean;
  distanceKm: number | null;
  preferredVehicleCategory: string | null;
  totalWeightKg: number;
  items: readonly (SizedItem & { fragile: boolean; requiresRefrigeration: boolean; specialHandling?: string | null })[];
  needsLoading: boolean;
  needsUnloading: boolean;
  loadingBy: string | null;
  pickupDate: string | null;
  serviceType?: ServiceType | null;
}

export type PriceFactor =
  | { code: 'distance'; roadKm: number; straightKm: number }
  | { code: 'vehicle_category'; category: string; suggested: boolean }
  | { code: 'refrigeration' | 'fragile' | 'special_handling' | 'cargo_category' | 'urgent'; percent: number }
  | { code: 'loading' | 'unloading'; centimes: number }
  | { code: 'minimum_fare' }
  | { code: 'moving_extras_not_included' }
  | { code: 'tolls_not_included' };

export type PriceEstimate =
  | { available: true; currency: 'MAD'; suggestedCentimes: number; minCentimes: number; maxCentimes: number; factors: PriceFactor[]; isEstimate: true }
  | { available: false; reason: 'no_pricing_rules' | 'distance_unknown' | 'no_vehicle_class' | 'category_not_priced' | 'weight_unknown' };

/** Order in which vehicle classes are suggested when the customer did not choose one. */
const SUGGEST_ORDER = ['MOTORCYCLE', 'TRIPORTEUR', 'SMALL_UTILITY', 'PICKUP', 'FOURGON', 'CAMIONNETTE', 'TRUCK', 'HEAVY_TRUCK', 'SEMI_TRAILER'] as const satisfies readonly VehicleCategory[];
const CITY_ONLY: readonly string[] = ['MOTORCYCLE', 'TRIPORTEUR'];

/** Classes to suggest, smallest first. Motorcycles and triporteurs are never suggested between cities. */
export const suggestOrder = (service?: ServiceType | null): readonly VehicleCategory[] => (service === 'INTERCITY' ? SUGGEST_ORDER.filter((c) => !CITY_ONLY.includes(c)) : SUGGEST_ORDER);

/** Does the cargo usually go in this class? A large object of unknown size, or a house move, never goes by motorcycle. */
function classHolds(c: VehicleCategory, items: readonly SizedItem[], movingM3 = 0): boolean {
  if (c === 'MOTORCYCLE' && items.some((i) => i.category === 'MOVING' || (includes(BULKY_CARGO_CATEGORIES, i.category) && !sortedDims(i.lengthCm, i.widthCm, i.heightCm)))) return false;
  return !boxProblem(VEHICLE_CATEGORY_TYPICAL_BOX_CM[c], items, movingM3);
}

export function suggestVehicle(totalWeightKg: number, service?: ServiceType | null, items: readonly SizedItem[] = [], movingM3 = 0): VehicleCategory | undefined {
  return totalWeightKg > 0 ? suggestOrder(service).find((c) => VEHICLE_CATEGORY_TYPICAL_MAX_KG[c] >= totalWeightKg && classHolds(c, items, movingM3)) : undefined;
}

const pct = (v: number, p: number) => Math.round((v * (100 + p)) / 100);
const round10Mad = (c: number) => Math.max(1000, Math.round(c / 1000) * 1000);

export function estimatePrice(
  config: PricingConfig | null,
  input: PriceInput,
  typicalMaxKg: Readonly<Record<string, number>>,
  now = new Date(),
): PriceEstimate {
  if (!config) return { available: false, reason: 'no_pricing_rules' };
  if (input.distanceKm == null) return { available: false, reason: 'distance_unknown' };
  if (input.totalWeightKg <= 0) return { available: false, reason: 'weight_unknown' };

  const cold = input.items.some((i) => i.requiresRefrigeration);
  let category = input.preferredVehicleCategory;
  const suggested = !category;
  if (!category) {
    // Smallest class that can carry the weight and the size and that the admin has priced.
    const fitting: readonly VehicleCategory[] = cold ? ['REFRIGERATED_TRUCK'] : suggestOrder(input.serviceType);
    const candidates = fitting.filter((c) => (typicalMaxKg[c] ?? 0) >= input.totalWeightKg && classHolds(c, input.items, input.movingM3 ?? 0));
    if (!candidates.length) return { available: false, reason: 'no_vehicle_class' };
    category = candidates.find((c) => config.categories[c]) ?? null;
    if (!category) return { available: false, reason: 'category_not_priced' };
  }
  const rate = config.categories[category];
  if (!rate) return { available: false, reason: 'category_not_priced' };

  const factors: PriceFactor[] = [];
  const roadKm = Math.round(input.distanceKm * config.roadFactor);
  factors.push({ code: 'distance', roadKm, straightKm: input.distanceKm });
  factors.push({ code: 'vehicle_category', category, suggested });

  let price = rate.baseCentimes + rate.perKmCentimes * roadKm;
  if (price < rate.minCentimes) {
    price = rate.minCentimes;
    factors.push({ code: 'minimum_fare' });
  }

  const percent: [PriceFactor['code'], number, boolean][] = [
    ['refrigeration', config.refrigerationPercent, cold],
    ['fragile', config.fragilePercent, input.items.some((i) => i.fragile)],
    ['special_handling', config.specialHandlingPercent, input.items.some((i) => !!i.specialHandling)],
  ];
  const cargoPct = Math.max(0, ...input.items.map((i) => config.cargoCategoryPercent[i.category] ?? 0));
  percent.push(['cargo_category', cargoPct, cargoPct > 0]);
  if (input.pickupDate) {
    const hoursAway = (Date.parse(`${input.pickupDate}T12:00:00Z`) - now.getTime()) / 3_600_000;
    percent.push(['urgent', config.urgentPercent, hoursAway <= config.urgentWithinHours]);
  }
  for (const [code, p, applies] of percent) {
    if (applies && p > 0) {
      price = pct(price, p);
      factors.push({ code, percent: p } as PriceFactor);
    }
  }

  const carrierHandles = input.loadingBy === 'CARRIER' || input.loadingBy === 'SHARED';
  if (input.needsLoading && carrierHandles && config.loadingFeeCentimes > 0) {
    price += config.loadingFeeCentimes;
    factors.push({ code: 'loading', centimes: config.loadingFeeCentimes });
  }
  if (input.needsUnloading && carrierHandles && config.unloadingFeeCentimes > 0) {
    price += config.unloadingFeeCentimes;
    factors.push({ code: 'unloading', centimes: config.unloadingFeeCentimes });
  }
  if (input.movingExtras) factors.push({ code: 'moving_extras_not_included' });
  factors.push({ code: 'tolls_not_included' });

  const suggestedCentimes = round10Mad(price);
  return {
    available: true,
    currency: 'MAD',
    suggestedCentimes,
    minCentimes: round10Mad(pct(suggestedCentimes, -config.spreadPercent)),
    maxCentimes: round10Mad(pct(suggestedCentimes, config.spreadPercent)),
    factors,
    isEstimate: true,
  };
}

// ---------------------------------------------------------------------------
// Services and routes
// ---------------------------------------------------------------------------

export interface ZonedCity {
  slug: string;
  zone: string;
}

/** One zone = local (Agadir → Inezgane), two zones = intercity. A local request asked for by motorcycle is a delivery. */
export function serviceTypeOf(pickup: { zone: string } | null | undefined, dropoff: { zone: string } | null | undefined, preferredVehicleCategory?: string | null): ServiceType | null {
  if (!pickup || !dropoff) return null;
  if (pickup.zone !== dropoff.zone) return 'INTERCITY';
  return preferredVehicleCategory === 'MOTORCYCLE' ? 'MOTO_DELIVERY' : 'LOCAL_TRANSPORT';
}

/** Usual roads linking the launch cities, as ordered city slugs. They read in both directions. */
export const ROUTE_PRESETS = [
  { key: 'main', cities: ['agadir', 'marrakech', 'settat', 'berrechid', 'casablanca', 'mohammedia', 'temara', 'rabat', 'sale', 'kenitra', 'larache', 'tanger'] },
  { key: 'coast', cities: ['agadir', 'essaouira', 'safi', 'el-jadida', 'casablanca'] },
] as const;
export type RouteKey = (typeof ROUTE_PRESETS)[number]['key'];

/** Known roads between two cities: the cities passed through, in travel order. Suburbs use their zone's main city. */
export function routeOptions(from: ZonedCity, to: ZonedCity): { key: RouteKey; via: string[] }[] {
  if (from.zone === to.zone) return [];
  return ROUTE_PRESETS.flatMap(({ key, cities }) => {
    const list = cities as readonly string[];
    const at = (c: ZonedCity) => (list.includes(c.slug) ? list.indexOf(c.slug) : list.indexOf(c.zone));
    const a = at(from);
    const b = at(to);
    if (a < 0 || b < 0 || a === b) return [];
    const via = a < b ? list.slice(a + 1, b) : list.slice(b + 1, a).reverse();
    return via.length ? [{ key, via }] : [];
  });
}

// ---------------------------------------------------------------------------
// Vehicle documents
// ---------------------------------------------------------------------------

/**
 * required: ALO CAMIO will not verify the vehicle without it. recommended: asked for, not blocking.
 * to_confirm: may be required by law for this vehicle; not confirmed by a lawyer yet, so never enforced nor stated as a duty.
 */
export type DocumentNeed = 'required' | 'recommended' | 'to_confirm';

export function vehicleDocumentPlan(v: { category: string; grossWeightKg?: number | null; trailerPlate?: string | null; refrigerated?: boolean }): { type: VehicleDocumentType; need: DocumentNeed }[] {
  const plan: { type: VehicleDocumentType; need: DocumentNeed }[] = [
    { type: 'CARTE_GRISE', need: 'required' },
    { type: 'INSURANCE', need: 'recommended' },
  ];
  if (v.category !== 'MOTORCYCLE') plan.push({ type: 'TECHNICAL_INSPECTION', need: 'recommended' });
  if (v.trailerPlate || v.category === 'SEMI_TRAILER') {
    plan.push({ type: 'TRAILER_CARTE_GRISE', need: 'required' }, { type: 'TRAILER_INSURANCE', need: 'recommended' }, { type: 'TRAILER_TECHNICAL_INSPECTION', need: 'recommended' });
  }
  const heavy = ['TRUCK', 'HEAVY_TRUCK', 'SEMI_TRAILER', 'SPECIALIZED_TRUCK', 'REFRIGERATED_TRUCK'].includes(v.category);
  if (v.grossWeightKg != null ? v.grossWeightKg > 3500 : heavy) plan.push({ type: 'TRANSPORT_AUTHORIZATION', need: 'to_confirm' });
  if (v.refrigerated) plan.push({ type: 'SANITARY_APPROVAL', need: 'to_confirm' });
  return plan;
}

/** Where a document stands on a given day (YYYY-MM-DD). It is valid through its last day. */
export function documentExpiry(expiresOn: string | null | undefined, today: string): 'expired' | 'soon' | null {
  if (!expiresOn) return null;
  if (expiresOn < today) return 'expired';
  return day(expiresOn) - day(today) <= DOCUMENT_REMINDER_DAYS ? 'soon' : null;
}

/** A tanker has no box to measure, and few motorcycles do. */
export const needsCargoBox = (v: { category?: string; bodyType?: string | null }): boolean => v.category !== 'MOTORCYCLE' && v.bodyType !== 'TANKER';

/** Verified vehicles registered before sizes were required: they miss every measured load until the carrier adds them. */
export function vehicleMissing(v: { category: string; bodyType?: string | null; cargoLengthCm?: number | null; cargoWidthCm?: number | null; cargoHeightCm?: number | null }): { box: boolean; body: boolean } {
  return { box: needsCargoBox(v) && !sortedDims(v.cargoLengthCm, v.cargoWidthCm, v.cargoHeightCm), body: !v.bodyType && includes(BODY_REQUIRED_CATEGORIES, v.category) };
}

/** Could this vehicle do house moves? Not a motorcycle, nor a body made for bulk goods. */
export const canOfferMoving = (v: { category: string; bodyType?: string | null }): boolean => v.category !== 'MOTORCYCLE' && !['TIPPER', 'TANKER', 'LIVESTOCK'].includes(v.bodyType ?? '');
