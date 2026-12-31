import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CARGO_CATEGORIES, MOVING_SIZES, MOVING_SIZE_M3, PURPOSE_CATEGORIES } from './constants';
import { createVehicleSchema } from './fleet';
import { movingSchema, requestDraftSchema } from './requests';
import { canOfferMoving, cargoFit, movingWeightKg, publishProblems, purposeOf, suggestVehicle, type FitVehicle } from './rules';

const truck: FitVehicle = { status: 'VERIFIED', category: 'CAMIONNETTE', maxWeightKg: 3500, bodyType: 'BOX', offersMoving: true, cargoLengthCm: 430, cargoWidthCm: 200, cargoHeightCm: 210, refrigerated: false }; // 18 m³
const item = { category: 'MOVING', quantityUnit: 'OTHER', weightKg: 1200, requiresRefrigeration: false };
const fit = (v: Partial<FitVehicle>, volumeM3: number | null) => cargoFit({ ...truck, ...v }, { items: [item], moving: { volumeM3 } });

test('every cargo category belongs to exactly one purpose', () => {
  const all = Object.values(PURPOSE_CATEGORIES).flat();
  assert.deepEqual([...all].sort(), [...CARGO_CATEGORIES].sort());
  assert.equal(purposeOf('APPLIANCES'), 'FURNITURE');
  assert.equal(purposeOf('MACHINERY'), 'GOODS');
  assert.equal(purposeOf(null), null);
});

test('a move goes only to vehicles that do moves and have the volume', () => {
  assert.deepEqual(fit({}, 10).problems, []);
  assert.deepEqual(fit({}, 10).notes.filter((n) => n !== 'weight_within_capacity'), ['volume_fits', 'offers_moving']);
  assert.deepEqual(fit({}, 18).problems, []);
  assert.deepEqual(fit({}, 19).problems, ['over_capacity_volume']);
  assert.deepEqual(fit({ offersMoving: false }, 10).problems, ['moving_not_offered']);
  assert.deepEqual(fit({ cargoLengthCm: null }, 10).problems, ['vehicle_dimensions_missing']);
  assert.deepEqual(fit({ bodyType: 'TIPPER' }, 10).problems, ['body_not_suitable']);
});

test('measured pieces share the space with the move', () => {
  const piano = { category: 'OTHER', quantityUnit: 'PIECE', weightKg: 200, lengthCm: 150, widthCm: 100, heightCm: 200, requiresRefrigeration: false }; // 3 m³
  assert.deepEqual(cargoFit(truck, { items: [item, piano], moving: { volumeM3: 14 } }).problems, []);
  assert.deepEqual(cargoFit(truck, { items: [item, piano], moving: { volumeM3: 16 } }).problems, ['over_capacity_volume']);
});

test('requests of before, without moving details, still reach every suitable vehicle', () => {
  const r = cargoFit({ ...truck, offersMoving: false }, { items: [item] });
  assert.equal(r.fits, true);
  assert.ok(r.notes.includes('dimensions_unverified'));
});

test('the suggested class holds the volume of each size', () => {
  const classes = MOVING_SIZES.map((s) => suggestVehicle(movingWeightKg(MOVING_SIZE_M3[s]), 'LOCAL_TRANSPORT', [{ category: 'MOVING' }], MOVING_SIZE_M3[s]));
  assert.deepEqual(classes, ['PICKUP', 'FOURGON', 'CAMIONNETTE', 'TRUCK', 'TRUCK']);
  assert.equal(suggestVehicle(100, 'LOCAL_TRANSPORT', [{ category: 'MOVING' }], 150), undefined);
});

test('publishing a move needs its volume and both floors, never dimensions', () => {
  const today = '2027-01-01';
  const draft = (moving: object | null) => requestDraftSchema.parse({ pickupCityId: 1, dropoffCityId: 1, pickupDate: '2027-01-10', items: [{ category: 'MOVING', description: 'x x', quantity: 1, quantityUnit: 'OTHER', weightKg: 1200 }], moving });
  assert.deepEqual(publishProblems(draft(null), today), ['moving_details_required']);
  assert.deepEqual(publishProblems(draft({ kind: 'FULL' }), today), ['moving_details_required']);
  assert.deepEqual(publishProblems(draft({ kind: 'FULL', volumeM3: 10, pickupFloor: 2 }), today), ['moving_floors_required']);
  assert.deepEqual(publishProblems(draft({ kind: 'FULL', volumeM3: 10, pickupFloor: 2, dropoffFloor: 0 }), today), []);
  // Details without the matching line of cargo.
  assert.deepEqual(publishProblems({ ...draft({ kind: 'FULL', volumeM3: 10, pickupFloor: 0, dropoffFloor: 0 }), items: [] }, today), ['items_required', 'moving_details_required']);
});

test('limits of the moving details, and who can offer moves', () => {
  for (const bad of [{ volumeM3: 0 }, { volumeM3: 151 }, { helpers: 11 }, { pickupFloor: 99 }, { phone: '0612345678' }]) assert.equal(movingSchema.safeParse({ kind: 'FULL', ...bad }).success, false, JSON.stringify(bad));
  assert.equal(canOfferMoving({ category: 'FOURGON' }), true);
  assert.equal(canOfferMoving({ category: 'MOTORCYCLE' }), false);
  assert.equal(canOfferMoving({ category: 'TRUCK', bodyType: 'TANKER' }), false);
  const v = createVehicleSchema.parse({ category: 'MOTORCYCLE', plateNumber: '12345-أ-6', maxWeightKg: 40 });
  assert.equal(v.offersMoving, undefined);
});
