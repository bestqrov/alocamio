import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cargoItemSchema, moroccoToday, publishProblems, requestDraftSchema } from './requests';

const sofa = { category: 'FURNITURE', description: 'Canapé 3 places', quantity: 1, quantityUnit: 'PIECE', weightKg: 80, lengthCm: 220, widthCm: 90, heightCm: 85 } as const;

test('cargo weight and dimensions default to "estimate"', () => {
  const item = cargoItemSchema.parse(sofa);
  assert.equal(item.weightIsEstimate, true);
  assert.equal(item.dimensionsAreEstimate, true);
});

test('cargo rejects impossible values and inconsistent temperatures', () => {
  assert.equal(cargoItemSchema.safeParse({ ...sofa, weightKg: 0 }).success, false);
  assert.equal(cargoItemSchema.safeParse({ ...sofa, quantity: 0 }).success, false);
  assert.equal(cargoItemSchema.safeParse({ ...sofa, minTempC: 2 }).success, false);
  assert.equal(cargoItemSchema.safeParse({ ...sofa, requiresRefrigeration: true, minTempC: 8, maxTempC: 2 }).success, false);
});

test('a draft may be incomplete, but coordinates come in pairs and stay in Morocco', () => {
  assert.equal(requestDraftSchema.safeParse({}).success, true);
  assert.equal(requestDraftSchema.safeParse({ pickupLat: 31.6 }).success, false);
  assert.equal(requestDraftSchema.safeParse({ pickupLat: 48.85, pickupLng: 2.35 }).success, false); // Paris
  assert.equal(requestDraftSchema.safeParse({ pickupLat: 31.63, pickupLng: -7.98 }).success, true);
  assert.equal(requestDraftSchema.safeParse({ status: 'PUBLISHED' }).success, false);
});

test('publishProblems lists what is missing', () => {
  const today = '2026-12-25';
  assert.deepEqual(publishProblems({}, today), ['pickup_city_required', 'dropoff_city_required', 'pickup_date_required', 'items_required']);
  const ok = requestDraftSchema.parse({ pickupCityId: 1, dropoffCityId: 2, pickupDate: '2026-12-26', items: [sofa] });
  assert.deepEqual(publishProblems(ok, today), []);
  assert.deepEqual(publishProblems({ ...ok, pickupDate: '2026-12-24' }, today), ['pickup_date_in_past']);
  assert.deepEqual(publishProblems({ ...ok, declaresRestrictedGoods: true }, today), ['restricted_goods_not_supported']);
  assert.deepEqual(publishProblems({ ...ok, needsLoading: true }, today), ['loading_responsibility_required']);
});

test('before that, moroccoToday follows the Casablanca time zone', () => {
  assert.equal(moroccoToday(new Date('2025-12-25T23:30:00Z')), '2025-12-26'); // GMT+1 at the time
});

test('since 20 September 2026 Morocco is on GMT: 23:30 UTC is still the same day', () => {
  assert.equal(moroccoToday(new Date('2026-12-30T23:30:00Z')), '2026-12-30');
  assert.equal(moroccoToday(new Date('2026-12-31T00:30:00Z')), '2026-12-31');
});
