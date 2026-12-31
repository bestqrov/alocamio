import { z } from 'zod';
import { phoneField } from './auth';
import {
  CARRIER_DOCUMENT_TYPES,
  COMPANY_DOCUMENT_TYPES,
  COMPANY_MEMBER_ROLES,
  TRAILER_CATEGORIES,
  VEHICLE_BODY_TYPES,
  VEHICLE_CATEGORIES,
  VEHICLE_DOCUMENT_TYPES,
  VEHICLE_MAX_DIMENSION_CM,
  VEHICLE_MAX_GROSS_KG,
  VEHICLE_MAX_WEIGHT_KG,
} from './constants';
import { LOCALES } from './roles';
import { vehicleMissing } from './rules';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

/**
 * Moroccan plates mix digits, an Arabic letter and a region code (e.g. "12345-أ-6"), plus WW/temporary formats.
 * We normalise separators and case, and keep the format permissive: an admin verifies against the carte grise.
 */
export function normalizePlate(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/[\s|/_.]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

const plateField = z
  .string()
  .transform(normalizePlate)
  .pipe(z.string().regex(/^[0-9A-Z\u0621-\u064A-]{4,16}$/, { message: 'invalid_plate' }));

// ---------- Profile ----------

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2, { message: 'name_too_short' }).max(80).optional(),
    locale: z.enum(LOCALES).optional(),
  })
  .strict();
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;

export const carrierProfileSchema = z
  .object({
    displayName: optionalText(80),
    baseCity: text(80),
    bio: optionalText(500),
    /** Shown to a customer only once a booking exists (Phase 4+). */
    whatsappPhone: phoneField.nullable().optional(),
  })
  .strict();
export type CarrierProfileInput = z.input<typeof carrierProfileSchema>;

// ---------- Vehicles ----------

const dimension = z.number().int().min(1).max(VEHICLE_MAX_DIMENSION_CM);
const temperature = z.number().int().min(-40).max(40);

const vehicleFields = z.object({
  category: z.enum(VEHICLE_CATEGORIES),
  plateNumber: plateField,
  make: optionalText(40),
  model: optionalText(40),
  year: z.number().int().min(1960).max(2100).nullable().optional(),
  maxWeightKg: z.number().int().min(1).max(VEHICLE_MAX_WEIGHT_KG),
  /** Gross weight on the carte grise (PTAC, or PTRA with a trailer). */
  grossWeightKg: z.number().int().min(1).max(VEHICLE_MAX_GROSS_KG).nullable().optional(),
  bodyType: z.enum(VEHICLE_BODY_TYPES).nullable().optional(),
  trailerPlate: plateField.nullable().optional(),
  cargoLengthCm: dimension.nullable().optional(),
  cargoWidthCm: dimension.nullable().optional(),
  cargoHeightCm: dimension.nullable().optional(),
  refrigerated: z.boolean().default(false),
  /** Does house and office moves. The carrier's own statement: changing it needs no new review. */
  offersMoving: z.boolean().optional(),
  minTempC: temperature.nullable().optional(),
  maxTempC: temperature.nullable().optional(),
});

type VehicleShape = Partial<z.output<typeof vehicleFields>>;

/** Rules between a vehicle's fields; the API checks them again on the merged result of an edit. */
export type VehicleRuleProblem = 'gross_weight_too_low' | 'trailer_plate_required' | 'trailer_not_allowed' | 'trailer_plate_same_as_vehicle';
export function vehicleRuleProblems(v: {
  category?: string;
  plateNumber?: string;
  maxWeightKg?: number;
  grossWeightKg?: number | null;
  trailerPlate?: string | null;
}): { path: string; message: VehicleRuleProblem }[] {
  const p: { path: string; message: VehicleRuleProblem }[] = [];
  if (v.grossWeightKg != null && v.maxWeightKg != null && v.grossWeightKg <= v.maxWeightKg) p.push({ path: 'grossWeightKg', message: 'gross_weight_too_low' });
  if (v.category === 'SEMI_TRAILER' && !v.trailerPlate) p.push({ path: 'trailerPlate', message: 'trailer_plate_required' });
  if (v.trailerPlate && v.category && !(TRAILER_CATEGORIES as readonly string[]).includes(v.category)) p.push({ path: 'trailerPlate', message: 'trailer_not_allowed' });
  if (v.trailerPlate && v.trailerPlate === v.plateNumber) p.push({ path: 'trailerPlate', message: 'trailer_plate_same_as_vehicle' });
  return p;
}

function checkVehicle(v: VehicleShape, ctx: z.RefinementCtx) {
  const hasTemp = (v.minTempC ?? null) !== null || (v.maxTempC ?? null) !== null;
  if (hasTemp && v.refrigerated === false) {
    ctx.addIssue({ code: 'custom', path: ['refrigerated'], message: 'temperature_requires_refrigeration' });
  }
  if (v.minTempC != null && v.maxTempC != null && v.minTempC > v.maxTempC) {
    ctx.addIssue({ code: 'custom', path: ['minTempC'], message: 'temperature_range_invalid' });
  }
  if (v.category === 'REFRIGERATED_TRUCK' && v.refrigerated === false) {
    ctx.addIssue({ code: 'custom', path: ['refrigerated'], message: 'refrigerated_category_requires_refrigeration' });
  }
}

export const createVehicleSchema = vehicleFields
  .extend({
    /** Omit for a personal vehicle; set to register it under a company you manage. */
    companyId: z.uuid().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    checkVehicle(v, ctx);
    // Only for new vehicles: an older one can still be edited without them.
    const missing = vehicleMissing(v);
    if (missing.box) ctx.addIssue({ code: 'custom', path: ['cargoLengthCm'], message: 'cargo_dimensions_required' });
    if (missing.body) ctx.addIssue({ code: 'custom', path: ['bodyType'], message: 'body_type_required' });
    for (const { path, message } of vehicleRuleProblems(v)) ctx.addIssue({ code: 'custom', path: [path], message });
  });
export type CreateVehicleInput = z.input<typeof createVehicleSchema>;

export const updateVehicleSchema = vehicleFields
  .partial()
  .extend({ refrigerated: z.boolean().optional() })
  .strict()
  .superRefine(checkVehicle);
export type UpdateVehicleInput = z.input<typeof updateVehicleSchema>;

/** Changing any of these after verification sends the vehicle back to review. */
export const VEHICLE_VERIFIED_FIELDS = [
  'category',
  'plateNumber',
  'maxWeightKg',
  'grossWeightKg',
  'trailerPlate',
  'bodyType',
  'cargoLengthCm',
  'cargoWidthCm',
  'cargoHeightCm',
  'refrigerated',
  'minTempC',
  'maxTempC',
] as const;

/** Filling one of these for the first time is not a change: the vehicle keeps its verification. */
export const VEHICLE_FILLABLE_FIELDS = ['bodyType', 'cargoLengthCm', 'cargoWidthCm', 'cargoHeightCm'] as const;

export const assignDriverSchema = z.object({ driverUserId: z.uuid().nullable() }).strict();

// ---------- Documents ----------

export const uploadDocumentSchema = z
  .object({
    type: z.enum(VEHICLE_DOCUMENT_TYPES),
    /** ISO date (YYYY-MM-DD), e.g. insurance end date. */
    expiresOn: z.iso.date().optional(),
  })
  .strict();
export type UploadDocumentInput = z.input<typeof uploadDocumentSchema>;

// ---------- Companies ----------

export const createCompanySchema = z
  .object({
    legalName: text(120),
    tradeName: optionalText(120),
    /** Identifiant Commun de l'Entreprise: 15 digits. */
    ice: z
      .string()
      .trim()
      .regex(/^\d{15}$/, { message: 'invalid_ice' })
      .optional(),
    city: text(80),
    phone: phoneField,
  })
  .strict();
export type CreateCompanyInput = z.input<typeof createCompanySchema>;

export const updateCompanySchema = z
  .object({
    tradeName: optionalText(120),
    city: text(80).optional(),
    phone: phoneField.optional(),
  })
  .strict();

export const inviteMemberSchema = z
  .object({
    /** Phone or email of an existing ALO CAMIO account. */
    identifier: z.string().trim().min(3).max(254),
    role: z.enum(COMPANY_MEMBER_ROLES).exclude(['OWNER']),
  })
  .strict();
export type InviteMemberInput = z.input<typeof inviteMemberSchema>;

// ---------- Admin review ----------

export const reviewDecisionSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('approve') }).strict(),
  z.object({ decision: z.literal('reject'), reason: z.string().trim().min(3).max(500) }).strict(),
]);
export type ReviewDecision = z.output<typeof reviewDecisionSchema>;

export const uploadCarrierDocumentSchema = z
  .object({ type: z.enum(CARRIER_DOCUMENT_TYPES), expiresOn: z.iso.date().optional() })
  .strict();
export const uploadCompanyDocumentSchema = z
  .object({ type: z.enum(COMPANY_DOCUMENT_TYPES), expiresOn: z.iso.date().optional() })
  .strict();
