import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cargoFit, redactContacts, type FitVehicle } from './rules';

const van: FitVehicle = { status: 'VERIFIED', category: 'FOURGON', maxWeightKg: 1500, cargoLengthCm: 300, cargoWidthCm: 170, cargoHeightCm: 170, refrigerated: false };
const fridge: FitVehicle = { ...van, category: 'REFRIGERATED_TRUCK', maxWeightKg: 5000, refrigerated: true, minTempC: -20, maxTempC: 8 };
const sofa = { weightKg: 80, lengthCm: 220, widthCm: 90, heightCm: 85, requiresRefrigeration: false };

test('a load within payload and box fits, with reasons', () => {
  const r = cargoFit(van, { items: [sofa, { weightKg: 400, requiresRefrigeration: false }] });
  assert.equal(r.fits, true);
  assert.deepEqual(r.notes, ['weight_within_capacity', 'dimensions_fit']);
  assert.equal(r.totalWeightKg, 480);
  assert.equal(r.loadPercent, 32);
});

test('cargo over capacity is rejected (spec test 4)', () => {
  const r = cargoFit(van, { items: [{ weightKg: 1000, requiresRefrigeration: false }, { weightKg: 501, requiresRefrigeration: false }] });
  assert.equal(r.fits, false);
  assert.deepEqual(r.problems, ['over_capacity_weight']);
});

test('exactly at capacity still fits', () => {
  assert.equal(cargoFit(van, { items: [{ weightKg: 1500, requiresRefrigeration: false }] }).fits, true);
});

test('an item longer than the box does not fit; rotation is allowed', () => {
  assert.deepEqual(cargoFit(van, { items: [{ ...sofa, lengthCm: 320 }] }).problems, ['item_too_large']);
  // 160 x 290 x 100 rotates to fit 300 x 170 x 170
  assert.equal(cargoFit(van, { items: [{ ...sofa, lengthCm: 160, widthCm: 290, heightCm: 100 }] }).fits, true);
});

test('unknown vehicle box is noted, not assumed to fit or fail', () => {
  const r = cargoFit({ ...van, cargoLengthCm: null }, { items: [sofa] });
  assert.equal(r.fits, true);
  assert.ok(r.notes.includes('dimensions_unverified'));
});

test('refrigeration and temperature ranges', () => {
  const chilled = { weightKg: 200, requiresRefrigeration: true, minTempC: 2, maxTempC: 6 };
  assert.deepEqual(cargoFit(van, { items: [chilled] }).problems, ['refrigeration_required']);
  assert.equal(cargoFit(fridge, { items: [chilled] }).fits, true);
  assert.deepEqual(cargoFit(fridge, { items: [{ ...chilled, minTempC: 10, maxTempC: 15 }] }).problems, ['temperature_not_supported']);
  assert.deepEqual(cargoFit(fridge, { items: [chilled, { ...chilled, minTempC: -18, maxTempC: -15 }] }).problems, ['temperature_conflict']);
  assert.deepEqual(cargoFit({ ...fridge, minTempC: null }, { items: [chilled] }).problems, ['temperature_not_supported']);
  // Refrigeration without a range only needs a refrigerated vehicle.
  assert.equal(cargoFit({ ...fridge, minTempC: null, maxTempC: null }, { items: [{ weightKg: 5, requiresRefrigeration: true }] }).fits, true);
});

test('unverified vehicle and wrong preferred category', () => {
  assert.deepEqual(cargoFit({ ...van, status: 'PENDING_VERIFICATION' }, { items: [sofa] }).problems, ['vehicle_not_verified']);
  assert.deepEqual(cargoFit(van, { preferredVehicleCategory: 'PICKUP', items: [sofa] }).problems, ['category_mismatch']);
  assert.ok(cargoFit(van, { preferredVehicleCategory: 'FOURGON', items: [sofa] }).notes.includes('category_match'));
});

test('contact details are hidden from free text', () => {
  assert.equal(redactContacts('appelez 06 12 34 56 78 svp'), 'appelez ••• svp');
  assert.equal(redactContacts('+212612345678 / a.b@mail.ma'), '••• / •••');
  assert.equal(redactContacts('3 cartons, étage 2, 2024'), '3 cartons, étage 2, 2024');
});
