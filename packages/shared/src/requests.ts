import { z } from 'zod';
import { paginationSchema } from './auth';
import {
  MAX_FLOOR,
  MAX_MOVING_HELPERS,
  MAX_MOVING_M3,
  MIN_FLOOR,
  MOVING_KINDS,
  MOVING_SIZES,
  CARGO_CATEGORIES,
  LOADING_RESPONSIBILITIES,
  MAX_CARGO_ITEMS,
  MAX_FLEXIBLE_DAYS,
  MOROCCO_BOUNDS,
  QUANTITY_UNITS,
  REQUEST_STATUSES,
  SERVICE_TYPES,
  VEHICLE_CATEGORIES,
  VEHICLE_MAX_DIMENSION_CM,
  VEHICLE_MAX_WEIGHT_KG,
} from './constants';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

const lat = z.number().min(MOROCCO_BOUNDS.minLat, { message: 'outside_morocco' }).max(MOROCCO_BOUNDS.maxLat, { message: 'outside_morocco' });
const lng = z.number().min(MOROCCO_BOUNDS.minLng, { message: 'outside_morocco' }).max(MOROCCO_BOUNDS.maxLng, { message: 'outside_morocco' });
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'invalid_time' });
const dimension = z.number().int().min(1).max(VEHICLE_MAX_DIMENSION_CM);
const temperature = z.number().int().min(-40).max(40);

export const cargoItemSchema = z
  .object({
    category: z.enum(CARGO_CATEGORIES),
    description: z.string().trim().min(2).max(300),
    quantity: z.number().int().min(1).max(100_000),
    quantityUnit: z.enum(QUANTITY_UNITS),
    /** Total weight of this line in kg (not per piece). */
    weightKg: z.number().int().min(1).max(VEHICLE_MAX_WEIGHT_KG),
    /** Weight and dimensions are estimates unless the customer says otherwise. Never inferred from photos. */
    weightIsEstimate: z.boolean().default(true),
    lengthCm: dimension.nullable().optional(),
    widthCm: dimension.nullable().optional(),
    heightCm: dimension.nullable().optional(),
    dimensionsAreEstimate: z.boolean().default(true),
    fragile: z.boolean().default(false),
    specialHandling: optionalText(300),
    requiresRefrigeration: z.boolean().default(false),
    minTempC: temperature.nullable().optional(),
    maxTempC: temperature.nullable().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const hasTemp = v.minTempC != null || v.maxTempC != null;
    if (hasTemp && !v.requiresRefrigeration) ctx.addIssue({ code: 'custom', path: ['requiresRefrigeration'], message: 'temperature_requires_refrigeration' });
    if (v.minTempC != null && v.maxTempC != null && v.minTempC > v.maxTempC) ctx.addIssue({ code: 'custom', path: ['minTempC'], message: 'temperature_range_invalid' });
  });
export type CargoItemInput = z.input<typeof cargoItemSchema>;
export type CargoItem = z.output<typeof cargoItemSchema>;

const floor = z.number().int().min(MIN_FLOOR).max(MAX_FLOOR).nullable().optional();

/** House or office move. Its size is a volume; the floors tell the carrier how much carrying there is. 0 = ground floor. */
export const movingSchema = z
  .object({
    kind: z.enum(MOVING_KINDS),
    size: z.enum(MOVING_SIZES).nullable().optional(),
    volumeM3: z.number().int().min(1).max(MAX_MOVING_M3).nullable().optional(),
    pickupFloor: floor,
    pickupElevator: z.boolean().default(false),
    dropoffFloor: floor,
    dropoffElevator: z.boolean().default(false),
    /** People the carrier should bring to carry. */
    helpers: z.number().int().min(0).max(MAX_MOVING_HELPERS).default(0),
    packing: z.boolean().default(false),
    dismantling: z.boolean().default(false),
  })
  .strict();
export type MovingInput = z.input<typeof movingSchema>;
export type MovingDetails = z.output<typeof movingSchema>;

/**
 * A draft can be saved incomplete (e.g. offline, step by step). Completeness is checked at publish time
 * by `publishProblems`, which the web app also uses to show a checklist.
 */
export const requestDraftSchema = z
  .object({
    pickupCityId: z.number().int().positive().nullable().optional(),
    pickupAddress: optionalText(200),
    pickupLat: lat.nullable().optional(),
    pickupLng: lng.nullable().optional(),
    dropoffCityId: z.number().int().positive().nullable().optional(),
    dropoffAddress: optionalText(200),
    dropoffLat: lat.nullable().optional(),
    dropoffLng: lng.nullable().optional(),
    /** YYYY-MM-DD, Morocco local date. */
    pickupDate: z.iso.date().nullable().optional(),
    pickupTimeFrom: time.nullable().optional(),
    pickupTimeTo: time.nullable().optional(),
    flexibleDays: z.number().int().min(0).max(MAX_FLEXIBLE_DAYS).default(0),
    preferredVehicleCategory: z.enum(VEHICLE_CATEGORIES).nullable().optional(),
    needsLoading: z.boolean().default(false),
    needsUnloading: z.boolean().default(false),
    loadingBy: z.enum(LOADING_RESPONSIBILITIES).nullable().optional(),
    notes: optionalText(1000),
    /** Restricted or dangerous goods are not opened automatically (spec §4): such requests cannot be published. */
    declaresRestrictedGoods: z.boolean().default(false),
    items: z.array(cargoItemSchema).max(MAX_CARGO_ITEMS).default([]),
    moving: movingSchema.nullable().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if ((v.pickupLat == null) !== (v.pickupLng == null)) ctx.addIssue({ code: 'custom', path: ['pickupLat'], message: 'incomplete_coordinates' });
    if ((v.dropoffLat == null) !== (v.dropoffLng == null)) ctx.addIssue({ code: 'custom', path: ['dropoffLat'], message: 'incomplete_coordinates' });
    if (v.pickupTimeFrom && v.pickupTimeTo && v.pickupTimeFrom > v.pickupTimeTo) ctx.addIssue({ code: 'custom', path: ['pickupTimeTo'], message: 'time_range_invalid' });
  });
export type RequestDraftInput = z.input<typeof requestDraftSchema>;
export type RequestDraft = z.output<typeof requestDraftSchema>;

export * from './rules';

export const cancelRequestSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();

/** Publishing is always an explicit human action (spec: AI never publishes on its own). */
export const publishRequestSchema = z.object({ confirmed: z.literal(true) }).strict();

const cityFilter = z.coerce.number().int().positive().optional();

/** Carrier feed filters. `myAreas`: only what starts in one of the carrier's work areas. */
export const availableRequestsQuerySchema = paginationSchema.extend({ pickupCityId: cityFilter, dropoffCityId: cityFilter, serviceType: z.enum(SERVICE_TYPES).optional(), myAreas: z.enum(['true', 'false']).optional() }).strict();

/** Admin: open or close one service in one city zone (by pickup). */
export const serviceAreaSchema = z.object({ zone: z.string().trim().min(1).max(40), service: z.enum(SERVICE_TYPES), enabled: z.boolean() }).strict();

export const myRequestsQuerySchema = paginationSchema.extend({ status: z.enum(REQUEST_STATUSES).optional() }).strict();
