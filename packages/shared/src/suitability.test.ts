import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VEHICLE_CATEGORY_TYPICAL_MAX_KG } from './constants';
import { createVehicleSchema, updateVehicleSchema } from './fleet';
import { notificationPath, notificationText } from './notification-texts';
import { availabilityProblems, cargoFit, documentExpiry, estimatePrice, needsDimensions, publishProblems, suggestVehicle, tripProblems, vehicleMissing, type FitItem, type FitVehicle } from './rules';

const truck: FitVehicle = { status: 'VERIFIED', category: 'TRUCK', maxWeightKg: 9000, bodyType: 'BOX', cargoLengthCm: 700, cargoWidthCm: 240, cargoHeightCm: 240, refrigerated: false };
const item = (category: string, extra: Partial<FitItem> = {}): FitItem => ({ category, quantityUnit: 'PIECE', weightKg: 100, lengthCm: 100, widthCm: 80, heightCm: 60, requiresRefrigeration: false, ...extra });
const loose = (category: string) => item(category, { quantityUnit: 'OTHER', lengthCm: null, widthCm: null, heightCm: null });
const problems = (v: Partial<FitVehicle>, i: FitItem, preferredVehicleCategory?: string) => cargoFit({ ...truck, ...v }, { items: [i], preferredVehicleCategory }).problems;

test('the size is asked for only where it helps choose the vehicle', () => {
  const light = { totalWeightKg: 10 };
  const heavy = { totalWeightKg: 51 };
  assert.equal(needsDimensions({ category: 'PARCELS', quantityUnit: 'BOX' }, light), false);
  assert.equal(needsDimensions({ category: 'PARCELS', quantityUnit: 'BOX' }, { ...light, preferredVehicleCategory: 'MOTORCYCLE' }), false);
  assert.equal(needsDimensions({ category: 'PARCELS', quantityUnit: 'BOX' }, { ...light, preferredVehicleCategory: 'TRIPORTEUR' }), true);
  assert.equal(needsDimensions({ category: 'PARCELS', quantityUnit: 'PALLET' }, heavy), true);
  assert.equal(needsDimensions({ category: 'FURNITURE', quantityUnit: 'PIECE' }, light), true);
  assert.equal(needsDimensions({ category: 'CONSTRUCTION_MATERIALS', quantityUnit: 'BAG' }, heavy), false);
  assert.equal(needsDimensions({ category: 'CONSTRUCTION_MATERIALS', quantityUnit: 'OTHER' }, heavy), false);
  assert.equal(needsDimensions({ category: 'MOVING', quantityUnit: 'PIECE' }, heavy), false);
});

test('a request cannot be published without the sizes it needs', () => {
  const base = { pickupCityId: 1, dropoffCityId: 2, pickupDate: '2027-01-10' };
  const parcel = { category: 'PARCELS', description: 'x', quantity: 1, quantityUnit: 'BOX', weightKg: 30, weightIsEstimate: true, dimensionsAreEstimate: true, fragile: false, requiresRefrigeration: false } as const;
  assert.deepEqual(publishProblems({ ...base, items: [parcel] }, '2027-01-01'), []);
  // Two light lines make a heavy load.
  assert.deepEqual(publishProblems({ ...base, items: [parcel, parcel] }, '2027-01-01'), ['dimensions_required']);
  const sized = { ...parcel, lengthCm: 40, widthCm: 30, heightCm: 20 };
  assert.deepEqual(publishProblems({ ...base, items: [sized, sized] }, '2027-01-01'), []);
  assert.deepEqual(publishProblems({ ...base, items: [sized, { ...sized, heightCm: null }] }, '2027-01-01'), ['dimensions_required']);
});

test('the body has to suit the cargo', () => {
  assert.deepEqual(problems({}, item('FURNITURE')), []);
  assert.deepEqual(problems({ bodyType: 'TANKER' }, item('FURNITURE')), ['body_not_suitable']);
  assert.deepEqual(problems({ bodyType: 'TANKER' }, item('AGRICULTURAL')), ['body_not_suitable']); // crates
  assert.deepEqual(problems({ bodyType: 'TANKER', cargoLengthCm: null }, loose('AGRICULTURAL')), []);
  assert.deepEqual(problems({ bodyType: 'TIPPER' }, item('APPLIANCES')), ['body_not_suitable']);
  assert.deepEqual(problems({ bodyType: 'TIPPER' }, loose('CONSTRUCTION_MATERIALS')), []);
  assert.deepEqual(problems({ bodyType: 'LIVESTOCK' }, item('FOOD_DRY')), ['body_not_suitable']);
  assert.deepEqual(problems({ category: 'SPECIALIZED_TRUCK', bodyType: null }, item('FURNITURE')), ['body_not_suitable']);
  assert.deepEqual(problems({ category: 'SPECIALIZED_TRUCK', bodyType: null }, item('FURNITURE'), 'SPECIALIZED_TRUCK'), []);
  assert.deepEqual(problems({ category: 'SPECIALIZED_TRUCK', bodyType: 'OTHER' }, item('MACHINERY')), []);
  assert.deepEqual(problems({ category: 'MOTORCYCLE', maxWeightKg: 200 }, loose('MOVING')), ['body_not_suitable']);
  // One unsuitable line is enough.
  assert.equal(cargoFit({ ...truck, bodyType: 'TIPPER' }, { items: [loose('CONSTRUCTION_MATERIALS'), item('TEXTILES')] }).fits, false);
});

test('open or unknown bodies are said, not refused', () => {
  const notes = (v: Partial<FitVehicle>, i: FitItem) => cargoFit({ ...truck, ...v }, { items: [i] }).notes;
  assert.ok(notes({ bodyType: 'FLATBED' }, item('FURNITURE')).includes('open_body'));
  assert.ok(notes({ category: 'PICKUP', bodyType: null }, item('PARCELS')).includes('open_body'));
  assert.ok(!notes({ bodyType: 'FLATBED' }, loose('CONSTRUCTION_MATERIALS')).includes('open_body'));
  assert.ok(notes({ bodyType: null }, item('FURNITURE')).includes('body_unverified'));
});

test('a motorcycle without a declared box takes only small pieces', () => {
  const moto = { category: 'MOTORCYCLE', maxWeightKg: 60, bodyType: null, cargoLengthCm: null, cargoWidthCm: null, cargoHeightCm: null };
  assert.deepEqual(problems(moto, item('PARCELS', { weightKg: 10, lengthCm: 40, widthCm: 30, heightCm: 20 })), []);
  assert.deepEqual(problems(moto, item('FURNITURE', { weightKg: 30, lengthCm: 190, widthCm: 90, heightCm: 20 })), ['item_too_large']);
});

test('the suggested class can hold the size, not only the weight', () => {
  const mattress = { category: 'FURNITURE', quantity: 1, lengthCm: 190, widthCm: 90, heightCm: 20 };
  assert.equal(suggestVehicle(20, 'LOCAL_TRANSPORT', [{ category: 'PARCELS' }]), 'MOTORCYCLE');
  assert.equal(suggestVehicle(20, 'LOCAL_TRANSPORT', [{ category: 'FURNITURE' }]), 'TRIPORTEUR');
  assert.equal(suggestVehicle(20, 'LOCAL_TRANSPORT', [mattress]), 'PICKUP');
  assert.equal(suggestVehicle(20, 'LOCAL_TRANSPORT', [{ ...mattress, lengthCm: 1000 }]), 'SEMI_TRAILER');
  assert.equal(suggestVehicle(20, 'LOCAL_TRANSPORT', [{ ...mattress, lengthCm: 1500 }]), undefined);
});

test('the reference price uses a class that holds the size', () => {
  const rate = { baseCentimes: 1000, perKmCentimes: 100, minCentimes: 1000 };
  const config = { roadFactor: 1, spreadPercent: 10, categories: { MOTORCYCLE: rate, PICKUP: rate }, refrigerationPercent: 0, fragilePercent: 0, specialHandlingPercent: 0, cargoCategoryPercent: {}, loadingFeeCentimes: 0, unloadingFeeCentimes: 0, urgentPercent: 0, urgentWithinHours: 0 };
  const items = [{ category: 'PARCELS', fragile: false, requiresRefrigeration: false, quantity: 1, lengthCm: 200, widthCm: 20, heightCm: 20 }];
  const e = estimatePrice(config, { distanceKm: 10, preferredVehicleCategory: null, totalWeightKg: 20, items, needsLoading: false, needsUnloading: false, loadingBy: null, pickupDate: null, serviceType: 'LOCAL_TRANSPORT' }, VEHICLE_CATEGORY_TYPICAL_MAX_KG);
  assert.equal(e.available && e.factors.some((f) => f.code === 'vehicle_category' && f.category === 'PICKUP'), true);
});

test('loading hours against a planned trip', () => {
  const trip = { status: 'OPEN', departureDate: '2027-01-10', flexibleDays: 0, departureTimeFrom: '08:00', departureTimeTo: '10:00', capacityKg: 1000, reservedKg: 0, acceptedCategories: [] };
  const load = { pickupDate: '2027-01-10', flexibleDays: 0, totalWeightKg: 100, categories: ['FURNITURE'] };
  assert.deepEqual(tripProblems(trip, load), []);
  // At the origin: ready before the vehicle leaves, or not.
  assert.deepEqual(tripProblems(trip, { ...load, pickupTimeFrom: '10:00' }), []);
  assert.deepEqual(tripProblems(trip, { ...load, pickupTimeFrom: '14:00' }), ['trip_time_mismatch']);
  // Ready the evening before when the date is flexible.
  assert.deepEqual(tripProblems(trip, { ...load, pickupTimeFrom: '14:00', flexibleDays: 1 }), []);
  // 200 km further the vehicle passes from 10:00 at the earliest.
  assert.deepEqual(tripProblems(trip, { ...load, pickupTimeFrom: '14:00', kmFromOrigin: 200 }), []);
  assert.deepEqual(tripProblems(trip, { ...load, pickupTimeTo: '09:00', kmFromOrigin: 200 }), ['trip_time_mismatch']);
  assert.deepEqual(tripProblems({ ...trip, departureTimeFrom: null, departureTimeTo: null }, { ...load, pickupTimeFrom: '14:00' }), []);
  // The date problem is said once, not twice.
  assert.deepEqual(tripProblems(trip, { ...load, pickupDate: '2027-01-15', pickupTimeFrom: '14:00' }), ['trip_date_mismatch']);
});

test('loading hours against a vehicle free now', () => {
  const now = new Date('2026-12-30T12:00:00Z');
  const a = { status: 'ACTIVE', availableFrom: now, availableUntil: new Date('2026-12-30T18:00:00Z'), capacityKg: 1000, reservedKg: 0, acceptedCategories: [] };
  const load = { pickupDate: '2026-12-30', flexibleDays: 0, totalWeightKg: 100, categories: ['FURNITURE'] };
  assert.deepEqual(availabilityProblems(a, { ...load, pickupTimeFrom: '09:00', pickupTimeTo: '13:00' }, now), []);
  assert.deepEqual(availabilityProblems(a, { ...load, pickupTimeTo: '11:00' }, now), ['availability_time_mismatch']);
  assert.deepEqual(availabilityProblems(a, { ...load, pickupTimeFrom: '19:00' }, now), ['availability_time_mismatch']);
  assert.deepEqual(availabilityProblems({ ...a, availableUntil: new Date('2026-12-31T12:00:00Z') }, { ...load, pickupTimeTo: '11:00', flexibleDays: 1 }, now), []);
});

test('new vehicles state their size, and trucks their body; older ones can still be edited', () => {
  const box = { cargoLengthCm: 400, cargoWidthCm: 200, cargoHeightCm: 200 };
  const v = { plateNumber: '12345-أ-6', maxWeightKg: 40 };
  const codes = (x: object) => createVehicleSchema.safeParse({ ...v, ...x }).error?.issues.map((i) => i.message) ?? [];
  assert.deepEqual(codes({ category: 'MOTORCYCLE' }), []);
  assert.deepEqual(codes({ category: 'FOURGON' }), ['cargo_dimensions_required']);
  assert.deepEqual(codes({ category: 'FOURGON', ...box }), []);
  assert.deepEqual(codes({ category: 'TRUCK', ...box }), ['body_type_required']);
  assert.deepEqual(codes({ category: 'SPECIALIZED_TRUCK', bodyType: 'TANKER' }), []);
  assert.equal(updateVehicleSchema.safeParse({ make: 'Isuzu' }).success, true);
  assert.deepEqual(vehicleMissing({ category: 'TRUCK' }), { box: true, body: true });
});

test('documents: ending soon, ended, and what the reminder says', () => {
  assert.equal(documentExpiry(null, '2027-01-01'), null);
  assert.equal(documentExpiry('2027-02-01', '2027-01-01'), null);
  assert.equal(documentExpiry('2027-01-31', '2027-01-01'), 'soon');
  assert.equal(documentExpiry('2027-01-01', '2027-01-01'), 'soon');
  assert.equal(documentExpiry('2026-12-31', '2027-01-01'), 'expired');
  const data = { documentType: 'INSURANCE', expiresOn: '2027-01-31', vehicleId: 'v1', plateNumber: '12345-أ-6' };
  assert.equal(notificationText('fr', 'document.expiring', data).replace(/[\u2066\u2069]/g, '').replace(/\u2011/g, '-'), 'Document bientôt expiré : Assurance 12345-أ-6 (2027-01-31)');
  assert.match(notificationText('ar', 'document.expired', data), /التأمين/);
  assert.equal(notificationPath('ar', data), '/ar/vehicles/v1');
  assert.equal(notificationPath('ar', { documentType: 'DRIVING_LICENSE' }), '/ar/carrier');
  assert.equal(notificationPath('fr', { documentType: 'TRANSPORT_LICENSE', companyId: 'c1' }), '/fr/companies/c1');
});
