import { z } from 'zod';
import { CARGO_CATEGORIES, DEFAULT_OFFER_VALIDITY_HOURS, MAX_FLEXIBLE_DAYS, MAX_OFFER_VALIDITY_HOURS, MAX_PRICE_CENTIMES, MAX_TRIP_STOPS, MIN_PRICE_CENTIMES, TRIP_STATUSES, VEHICLE_MAX_WEIGHT_KG } from './constants';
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
    ...tripFields,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.originCityId === v.destinationCityId) ctx.addIssue({ code: 'custom', path: ['destinationCityId'], message: 'same_origin_destination' });
    const all = [v.originCityId, ...(v.viaCityIds ?? []), v.destinationCityId];
    if (v.viaCityIds?.length && new Set(all).size !== all.length) ctx.addIssue({ code: 'custom', path: ['viaCityIds'], message: 'route_city_repeated' });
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
    capacityKg: tripFields.capacityKg.optional(),
    acceptedCategories: z.array(z.enum(CARGO_CATEGORIES)).max(CARGO_CATEGORIES.length).optional(),
    notes: tripFields.notes,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing_to_update' })
  .superRefine(timesOrdered);

export const myTripsQuerySchema = paginationSchema.extend({ status: z.enum(TRIP_STATUSES).optional() }).strict();

export const reasonSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();

/** Price is integer centimes (e.g. 1 250,00 MAD = 125000). */
export const createOfferSchema = z
  .object({
    vehicleId: z.uuid(),
    tripId: z.uuid().nullable().optional(),
    priceCentimes: price,
    includesLoading: z.boolean().default(false),
    includesUnloading: z.boolean().default(false),
    includesTolls: z.boolean().default(false),
    extraServices: text(300),
    notes: text(500),
    validHours: z.number().int().min(1).max(MAX_OFFER_VALIDITY_HOURS).default(DEFAULT_OFFER_VALIDITY_HOURS),
  })
  .strict();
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
