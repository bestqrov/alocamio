import { z } from 'zod';
import { CARGO_CATEGORIES, MAX_PRICE_CENTIMES, VEHICLE_CATEGORIES } from './constants';
import type { PricingConfig } from './rules';

const centimes = z.number().int().min(0).max(MAX_PRICE_CENTIMES);
const percent = z.number().int().min(0).max(200);

const rate = z.object({ baseCentimes: centimes, perKmCentimes: z.number().int().min(0).max(1_000_000), minCentimes: centimes }).strict();

/** Admin-defined pricing rules. Every value is explicit: there are no built-in market prices. */
export const pricingConfigSchema = z
  .object({
    roadFactor: z.number().min(1).max(2),
    spreadPercent: z.number().int().min(0).max(50),
    categories: z.partialRecord(z.enum(VEHICLE_CATEGORIES), rate),
    refrigerationPercent: percent,
    fragilePercent: percent,
    specialHandlingPercent: percent,
    cargoCategoryPercent: z.partialRecord(z.enum(CARGO_CATEGORIES), percent).default({}),
    loadingFeeCentimes: centimes,
    unloadingFeeCentimes: centimes,
    urgentPercent: percent,
    urgentWithinHours: z.number().int().min(1).max(168),
  })
  .strict()
  .refine((c) => Object.keys(c.categories).length > 0, { message: 'pricing_needs_a_category', path: ['categories'] }) satisfies z.ZodType<PricingConfig>;

export const createPricingRulesSchema = z.object({ config: pricingConfigSchema, notes: z.string().trim().max(500).optional() }).strict();
