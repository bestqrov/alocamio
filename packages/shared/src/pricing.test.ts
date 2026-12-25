import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLE_CATEGORY_TYPICAL_MAX_KG } from './constants';
import { pricingConfigSchema } from './pricing';
import { estimatePrice, type PriceInput, type PricingConfig } from './rules';

// Test values only — not market prices.
const config: PricingConfig = pricingConfigSchema.parse({
  roadFactor: 1.2,
  spreadPercent: 15,
  categories: { FOURGON: { baseCentimes: 20000, perKmCentimes: 500, minCentimes: 30000 }, REFRIGERATED_TRUCK: { baseCentimes: 50000, perKmCentimes: 900, minCentimes: 60000 } },
  refrigerationPercent: 0,
  fragilePercent: 10,
  specialHandlingPercent: 0,
  cargoCategoryPercent: { MACHINERY: 20 },
  loadingFeeCentimes: 10000,
  unloadingFeeCentimes: 10000,
  urgentPercent: 25,
  urgentWithinHours: 24,
});

const now = new Date('2027-01-01T08:00:00Z');
const input: PriceInput = {
  distanceKm: 200,
  preferredVehicleCategory: null,
  totalWeightKg: 1200,
  items: [{ category: 'FURNITURE', fragile: false, requiresRefrigeration: false }],
  needsLoading: false,
  needsUnloading: false,
  loadingBy: null,
  pickupDate: '2027-01-05',
};

test('no admin rules → no number, never an invented price', () => {
  assert.deepEqual(estimatePrice(null, input, VEHICLE_CATEGORY_TYPICAL_MAX_KG, now), { available: false, reason: 'no_pricing_rules' });
});

test('distance × vehicle class, rounded to 10 MAD, with a range and every factor explained', () => {
  const r = estimatePrice(config, input, VEHICLE_CATEGORY_TYPICAL_MAX_KG, now);
  assert.equal(r.available, true);
  if (!r.available) return;
  // 1200 kg → FOURGON suggested (1500 kg class). 200 km × 1.2 = 240 road km → 200 + 240×5 = 1400 MAD.
  assert.equal(r.suggestedCentimes, 140000);
  assert.equal(r.minCentimes, 119000);
  assert.equal(r.maxCentimes, 161000);
  assert.deepEqual(r.factors.map((f) => f.code), ['distance', 'vehicle_category', 'tolls_not_included']);
  assert.ok(Number.isInteger(r.suggestedCentimes));
});

test('fragile, cargo type, urgency and handling fees each add a visible factor', () => {
  const r = estimatePrice(
    config,
    { ...input, items: [{ category: 'MACHINERY', fragile: true, requiresRefrigeration: false }], needsLoading: true, needsUnloading: true, loadingBy: 'CARRIER', pickupDate: '2027-01-01' },
    VEHICLE_CATEGORY_TYPICAL_MAX_KG,
    now,
  );
  assert.equal(r.available, true);
  if (!r.available) return;
  assert.deepEqual(r.factors.map((f) => f.code), ['distance', 'vehicle_category', 'fragile', 'cargo_category', 'urgent', 'loading', 'unloading', 'tolls_not_included']);
  // 1400 → ×1.10 = 1540 → ×1.20 = 1848 → ×1.25 = 2310 → +100 +100 = 2510 MAD
  assert.equal(r.suggestedCentimes, 251000);
  // The customer loading themselves adds no fee.
  const self = estimatePrice(config, { ...input, needsLoading: true, loadingBy: 'CUSTOMER' }, VEHICLE_CATEGORY_TYPICAL_MAX_KG, now);
  assert.equal(self.available && self.suggestedCentimes, 140000);
});

test('missing data or unpriced classes give a reason instead of a number', () => {
  assert.deepEqual(estimatePrice(config, { ...input, distanceKm: null }, VEHICLE_CATEGORY_TYPICAL_MAX_KG, now), { available: false, reason: 'distance_unknown' });
  assert.deepEqual(estimatePrice(config, { ...input, preferredVehicleCategory: 'TRUCK' }, VEHICLE_CATEGORY_TYPICAL_MAX_KG, now), { available: false, reason: 'category_not_priced' });
  assert.deepEqual(estimatePrice(config, { ...input, totalWeightKg: 50_000 }, VEHICLE_CATEGORY_TYPICAL_MAX_KG, now), { available: false, reason: 'no_vehicle_class' });
  const cold = estimatePrice(config, { ...input, items: [{ category: 'FROZEN', fragile: false, requiresRefrigeration: true }] }, VEHICLE_CATEGORY_TYPICAL_MAX_KG, now);
  assert.equal(cold.available && cold.factors.find((f) => f.code === 'vehicle_category' && f.category === 'REFRIGERATED_TRUCK') !== undefined, true);
  assert.equal(estimatePrice(config, { ...input, distanceKm: 5 }, VEHICLE_CATEGORY_TYPICAL_MAX_KG, now).available && true, true);
});

test('pricing config is strict and bounded', () => {
  assert.equal(pricingConfigSchema.safeParse({ ...config, categories: {} }).success, false);
  assert.equal(pricingConfigSchema.safeParse({ ...config, roadFactor: 3 }).success, false);
  assert.equal(pricingConfigSchema.safeParse({ ...config, categories: { FOURGON: { baseCentimes: 1.5, perKmCentimes: 1, minCentimes: 0 } } }).success, false);
  assert.equal(pricingConfigSchema.safeParse({ ...config, marketPrice: 1 }).success, false);
});

test('the suggested class is the smallest one that fits and is priced', () => {
  // 400 kg would fit a triporteur, but only FOURGON is priced here, so FOURGON is used.
  const r = estimatePrice(config, { ...input, totalWeightKg: 400 }, VEHICLE_CATEGORY_TYPICAL_MAX_KG, now);
  assert.equal(r.available && r.factors.some((f) => f.code === 'vehicle_category' && f.category === 'FOURGON' && f.suggested), true);
});
