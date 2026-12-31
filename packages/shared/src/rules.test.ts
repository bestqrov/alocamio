import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeOptions, serviceTypeOf, suggestVehicle, vehicleDocumentPlan, cargoFit, redactContacts, type FitVehicle } from './rules';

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

test('measured cargo is never matched with a vehicle of unknown size', () => {
  assert.deepEqual(cargoFit({ ...van, cargoLengthCm: null }, { items: [sofa] }).problems, ['vehicle_dimensions_missing']);
  // Unmeasured cargo (bags, older requests) still can be, with a warning.
  const r = cargoFit({ ...van, cargoLengthCm: null }, { items: [{ category: 'FURNITURE', quantityUnit: 'PIECE', weightKg: 80, requiresRefrigeration: false }] });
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
  const other = cargoFit(van, { preferredVehicleCategory: 'PICKUP', items: [sofa] });
  assert.equal(other.fits, true); // a preference never hides a vehicle that can carry the load
  assert.ok(other.notes.includes('category_differs'));
  assert.deepEqual(cargoFit(van, { preferredVehicleCategory: 'REFRIGERATED_TRUCK', items: [sofa] }).problems, ['refrigeration_required']);
  assert.deepEqual(cargoFit(van, { preferredVehicleCategory: 'SPECIALIZED_TRUCK', items: [sofa] }).problems, ['category_mismatch']);
  assert.ok(cargoFit(van, { preferredVehicleCategory: 'FOURGON', items: [sofa] }).notes.includes('category_match'));
});

test('contact details are hidden from free text', () => {
  assert.equal(redactContacts('appelez 06 12 34 56 78 svp'), 'appelez ••• svp');
  assert.equal(redactContacts('+212612345678 / a.b@mail.ma'), '••• / •••');
  assert.equal(redactContacts('3 cartons, étage 2, 2024'), '3 cartons, étage 2, 2024');
});

import { datesOverlap, formatMad, madToCentimes, tripProblems } from './rules';

test('MAD amounts are parsed to integer centimes without floating point', () => {
  assert.equal(madToCentimes('1250'), 125000);
  assert.equal(madToCentimes('1 250,5'), 125050);
  assert.equal(madToCentimes('1250.05 MAD'), 125005);
  assert.equal(madToCentimes('0,10'), 10);
  assert.equal(madToCentimes('19.99'), 1999);
  for (const bad of ['', '-5', '1,234,567', '12.345', 'abc', '1e5']) assert.equal(madToCentimes(bad), null, bad);
  assert.equal(formatMad(125000, 'fr').replace(/[\s\u202f\u00a0]/g, ' '), '1 250 MAD');
  assert.match(formatMad(125050, 'fr'), /^1.250,50 MAD$/);
});

test('trip compatibility: capacity, categories and date windows', () => {
  const trip = { status: 'OPEN', departureDate: '2027-01-10', flexibleDays: 1, capacityKg: 1000, reservedKg: 600, acceptedCategories: ['FURNITURE'] };
  const load = { pickupDate: '2027-01-12', flexibleDays: 1, totalWeightKg: 400, categories: ['FURNITURE'] };
  assert.deepEqual(tripProblems(trip, load), []);
  assert.deepEqual(tripProblems(trip, { ...load, totalWeightKg: 401 }), ['trip_capacity_exceeded']);
  assert.deepEqual(tripProblems(trip, { ...load, categories: ['FURNITURE', 'FROZEN'] }), ['trip_category_not_accepted']);
  assert.deepEqual(tripProblems(trip, { ...load, pickupDate: '2027-01-13' }), ['trip_date_mismatch']);
  assert.deepEqual(tripProblems({ ...trip, status: 'CANCELLED', acceptedCategories: [] }, load), ['trip_not_open']);
  assert.equal(datesOverlap('2027-01-10', 0, '2027-01-10', 0), true);
  assert.equal(datesOverlap('2027-01-10', 0, '2027-01-11', 0), false);
});

test('the total volume counts every piece, not one', () => {
  const kangoo: FitVehicle = { ...van, category: 'SMALL_UTILITY', maxWeightKg: 800, cargoLengthCm: 180, cargoWidthCm: 120, cargoHeightCm: 110 };
  const box = { weightKg: 200, lengthCm: 100, widthCm: 100, heightCm: 100, requiresRefrigeration: false };
  assert.deepEqual(cargoFit(kangoo, { items: [{ ...box, quantity: 20 }] }).problems, ['over_capacity_volume']);
  assert.equal(cargoFit(kangoo, { items: [{ ...box, quantity: 2 }] }).fits, true);
  assert.equal(cargoFit(kangoo, { items: [box] }).fits, true);
  assert.deepEqual(cargoFit(kangoo, { items: [{ ...box, quantity: 2 }, box] }).problems, ['over_capacity_volume']);
});

test('hides phone numbers typed with Arabic digits', () => {
  assert.equal(redactContacts('عيط ليا ٠٦١٢٣٤٥٦٧٨'), 'عيط ليا •••');
  assert.equal(redactContacts('٣ كراتن'), '٣ كراتن');
});

test('a zone decides what is local; a motorcycle makes it a delivery', () => {
  const agadir = { slug: 'agadir', zone: 'agadir' };
  const inezgane = { slug: 'inezgane', zone: 'agadir' };
  const casa = { slug: 'casablanca', zone: 'casablanca' };
  assert.equal(serviceTypeOf(agadir, inezgane), 'LOCAL_TRANSPORT');
  assert.equal(serviceTypeOf(agadir, inezgane, 'MOTORCYCLE'), 'MOTO_DELIVERY');
  assert.equal(serviceTypeOf(agadir, casa, 'MOTORCYCLE'), 'INTERCITY');
  assert.equal(serviceTypeOf(agadir, null), null);
});

test('every launch pair has a known road, readable in both directions', () => {
  const at = (slug: string, zone = slug) => ({ slug, zone });
  const via = (a: string, b: string) => routeOptions(at(a), at(b))[0]?.via;
  assert.deepEqual(via('agadir', 'casablanca'), ['marrakech', 'settat', 'berrechid']);
  assert.deepEqual(via('casablanca', 'agadir'), ['berrechid', 'settat', 'marrakech']);
  assert.ok(via('tanger', 'agadir')!.includes('casablanca') && via('tanger', 'agadir')!.includes('marrakech'));
  assert.ok(via('marrakech', 'tanger')!.includes('casablanca'));
  assert.deepEqual(routeOptions(at('inezgane', 'agadir'), at('marrakech')), []); // neighbours on the road: nothing in between
  assert.deepEqual(routeOptions(at('dcheira', 'agadir'), at('casablanca')).map((r) => r.key), ['main', 'coast']);
  assert.deepEqual(routeOptions(at('oujda'), at('fes')), []);
});

test('suggested vehicles: no motorcycle between cities', () => {
  assert.equal(suggestVehicle(20, 'LOCAL_TRANSPORT'), 'MOTORCYCLE');
  assert.equal(suggestVehicle(20, 'INTERCITY'), 'SMALL_UTILITY');
  assert.equal(suggestVehicle(28_000, 'INTERCITY'), 'SEMI_TRAILER');
  assert.equal(suggestVehicle(0), undefined);
});

test('documents follow the vehicle; legal ones are never marked as required', () => {
  const needs = (v: Parameters<typeof vehicleDocumentPlan>[0]) => Object.fromEntries(vehicleDocumentPlan(v).map((d) => [d.type, d.need]));
  assert.deepEqual(needs({ category: 'MOTORCYCLE' }), { CARTE_GRISE: 'required', INSURANCE: 'recommended' });
  const semi = needs({ category: 'SEMI_TRAILER', grossWeightKg: 40_000, trailerPlate: 'R-1234', refrigerated: true });
  assert.equal(semi.TRAILER_CARTE_GRISE, 'required');
  assert.equal(semi.TRANSPORT_AUTHORIZATION, 'to_confirm');
  assert.equal(semi.SANITARY_APPROVAL, 'to_confirm');
  assert.equal(needs({ category: 'FOURGON', grossWeightKg: 3500 }).TRANSPORT_AUTHORIZATION, undefined);
});
