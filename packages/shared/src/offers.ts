import { z } from 'zod';
import { CARGO_CATEGORIES, DEFAULT_AVAILABILITY_HOURS, DEFAULT_DETOUR_KM, DEFAULT_OFFER_VALIDITY_HOURS, DEFAULT_WORK_AREA_KM, MAX_AVAILABILITY_HOURS, MAX_DETOUR_KM, MAX_FLEXIBLE_DAYS, MAX_OFFER_VALIDITY_HOURS, MAX_PRICE_CENTIMES, MAX_TRIP_STOPS, MIN_PRICE_CENTIMES, TRIP_STATUSES, VEHICLE_MAX_WEIGHT_KG, WORK_AREA_RADII_KM } from './constants';
import { paginationSchema } from './auth';

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'invalid_time' });
const cityId = z.number().int().positive();
const price = z.number().int().min(MIN_PRICE_CENTIMES, { message: 'price_too_low' }).max(MAX_PRICE_CENTIMES, { message: 'price_too_high' });

/** Cities passed through, in order. Omitted = the usual road for this pair of cities, when known; [] = direct. */
const viaCityIds = z.array(cityId).max(MAX_TRIP_STOPS).optional();

const detour = z.number().int().min(1).max(MAX_DETOUR_KM);

const tripFields = {
  departureDate: z.iso.date(),
  flexibleDays: z.number().int().min(0).max(MAX_FLEXIBLE_DAYS).default(0),
  departureTimeFrom: time.nullable().optional(),
  departureTimeTo: time.nullable().optional(),
  capacityKg: z.number().int().min(1).max(VEHICLE_MAX_WEIGHT_KG),
  /** Empty = any cargo the vehicle can carry. */
  acceptedCategories: z.array(z.enum(CARGO_CATEGORIES)).max(CARGO_CATEGORIES.length).default([]),
  notes: text(500),
};

const timesOrdered = (v: { departureTimeFrom?: string | null; departureTimeTo?: string | null }, ctx: z.RefinementCtx) => {
  if (v.departureTimeFrom && v.departureTimeTo && v.departureTimeFrom > v.departureTimeTo) {
    ctx.addIssue({ code: 'custom', path: ['departureTimeTo'], message: 'time_range_invalid' });
  }
};

/** A trip a carrier announces, possibly a return trip with spare capacity (spec §3.2, §6.1). */
export const createTripSchema = z
  .object({
    vehicleId: z.uuid(),
    originCityId: cityId,
    destinationCityId: cityId,
    isReturn: z.boolean().default(false),
    viaCityIds,
    /** How far from the route the carrier accepts to go; omitted = platform default. */
    maxDetourKm: detour.optional(),
    /** false = only loads going from around the origin to around the destination. */
    acceptsAlongRoute: z.boolean().default(true),
    /** Also announces the way back on this date, with the same vehicle, capacity and cities. */
    returnDate: z.iso.date().nullable().optional(),
    ...tripFields,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.originCityId === v.destinationCityId) ctx.addIssue({ code: 'custom', path: ['destinationCityId'], message: 'same_origin_destination' });
    const all = [v.originCityId, ...(v.viaCityIds ?? []), v.destinationCityId];
    if (v.viaCityIds?.length && new Set(all).size !== all.length) ctx.addIssue({ code: 'custom', path: ['viaCityIds'], message: 'route_city_repeated' });
    if (v.returnDate && v.returnDate < v.departureDate) ctx.addIssue({ code: 'custom', path: ['returnDate'], message: 'return_before_departure' });
    timesOrdered(v, ctx);
  });
export type CreateTripInput = z.input<typeof createTripSchema>;

export const updateTripSchema = z
  .object({
    departureDate: tripFields.departureDate.optional(),
    flexibleDays: z.number().int().min(0).max(MAX_FLEXIBLE_DAYS).optional(),
    departureTimeFrom: tripFields.departureTimeFrom,
    departureTimeTo: tripFields.departureTimeTo,
    viaCityIds,
    maxDetourKm: detour.optional(),
    acceptsAlongRoute: z.boolean().optional(),
    capacityKg: tripFields.capacityKg.optional(),
    acceptedCategories: z.array(z.enum(CARGO_CATEGORIES)).max(CARGO_CATEGORIES.length).optional(),
    notes: tripFields.notes,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing_to_update' })
  .superRefine(timesOrdered);

export const myTripsQuerySchema = paginationSchema.extend({ status: z.enum(TRIP_STATUSES).optional() }).strict();

const position = { lat: z.number().min(-90).max(90).nullable().optional(), lng: z.number().min(-180).max(180).nullable().optional() };
const positionComplete = (v: { lat?: number | null; lng?: number | null }) => (v.lat == null) === (v.lng == null);
const hours = z.number().int().min(1).max(MAX_AVAILABILITY_HOURS);

/** A vehicle free to load now (or from a given time), where it is, with or without a preferred destination. */
export const createAvailabilitySchema = z
  .object({
    vehicleId: z.uuid(),
    cityId,
    /** Given once by the carrier's phone, stored rounded to about 1 km. */
    ...position,
    destinationCityId: cityId.nullable().optional(),
    viaCityIds,
    maxDetourKm: detour.default(DEFAULT_DETOUR_KM),
    /** Omitted = the vehicle's full payload. */
    capacityKg: tripFields.capacityKg.optional(),
    acceptedCategories: tripFields.acceptedCategories,
    /** Omitted = now. */
    availableFrom: z.iso.datetime().nullable().optional(),
    hours: hours.default(DEFAULT_AVAILABILITY_HOURS),
    notes: tripFields.notes,
  })
  .strict()
  .refine(positionComplete, { path: ['lat'], message: 'position_incomplete' })
  .refine((v) => v.destinationCityId !== v.cityId, { path: ['destinationCityId'], message: 'same_origin_destination' });
export type CreateAvailabilityInput = z.input<typeof createAvailabilitySchema>;

/** `hours` counts again from now (or from the start, when it has not started): this is also how it is extended. */
export const updateAvailabilitySchema = z
  .object({
    cityId: cityId.optional(),
    ...position,
    destinationCityId: cityId.nullable().optional(),
    viaCityIds,
    maxDetourKm: detour.optional(),
    capacityKg: tripFields.capacityKg.optional(),
    acceptedCategories: z.array(z.enum(CARGO_CATEGORIES)).max(CARGO_CATEGORIES.length).optional(),
    hours: hours.optional(),
    notes: tripFields.notes,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing_to_update' })
  .refine(positionComplete, { path: ['lat'], message: 'position_incomplete' });

const radius = z.number().int().refine((n) => (WORK_AREA_RADII_KM as readonly number[]).includes(n), { message: 'invalid_radius' });

/** Where a carrier works. Omitted company = the carrier's own vehicles. */
export const createWorkAreaSchema = z
  .object({ companyId: z.uuid().nullable().optional(), cityId, radiusKm: radius.default(DEFAULT_WORK_AREA_KM), intercity: z.boolean().default(false) })
  .strict();
export const updateWorkAreaSchema = z
  .object({ radiusKm: radius.optional(), intercity: z.boolean().optional(), alerts: z.boolean().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing_to_update' });

export const reasonSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();

/** Price is integer centimes (e.g. 1 250,00 MAD = 125000). */
export const createOfferSchema = z
  .object({
    vehicleId: z.uuid(),
    tripId: z.uuid().nullable().optional(),
    availabilityId: z.uuid().nullable().optional(),
    priceCentimes: price,
    includesLoading: z.boolean().default(false),
    includesUnloading: z.boolean().default(false),
    includesTolls: z.boolean().default(false),
    extraServices: text(300),
    notes: text(500),
    validHours: z.number().int().min(1).max(MAX_OFFER_VALIDITY_HOURS).default(DEFAULT_OFFER_VALIDITY_HOURS),
  })
  .strict()
  .refine((v) => !(v.tripId && v.availabilityId), { path: ['availabilityId'], message: 'one_source_only' });
export type CreateOfferInput = z.input<typeof createOfferSchema>;

/** A carrier revises its own offer; the previous values stay in the offer's history. */
export const reviseOfferSchema = z
  .object({
    priceCentimes: price.optional(),
    includesLoading: z.boolean().optional(),
    includesUnloading: z.boolean().optional(),
    includesTolls: z.boolean().optional(),
    extraServices: text(300),
    notes: text(500),
    validHours: z.number().int().min(1).max(MAX_OFFER_VALIDITY_HOURS).optional(),
    message: text(500),
  })
  .strict()
  .refine((v) => Object.entries(v).some(([k, x]) => k !== 'message' && x !== undefined), { message: 'nothing_to_update' });

/** The customer proposes another price. */
export const counterOfferSchema = z.object({ priceCentimes: price, message: text(500) }).strict();
export const rejectOfferSchema = z.object({ reason: text(500) }).strict();
/**
 * Acceptance is always an explicit human action, on the exact offer the customer was looking at: `seenUpdatedAt` is the
 * offer's `updatedAt` as shown. If the carrier changed the price or the terms since, the API refuses with `offer_changed`.
 */
export const acceptOfferSchema = z.object({ confirmed: z.literal(true), seenUpdatedAt: z.iso.datetime() }).strict();
