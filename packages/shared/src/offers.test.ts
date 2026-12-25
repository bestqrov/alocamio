import { test } from 'node:test';
import assert from 'node:assert/strict';
import { counterOfferSchema, createOfferSchema, createTripSchema, reviseOfferSchema } from './offers';

const uuid = '0190a5d2-0000-7000-8000-000000000001';

test('offers: integer centimes only, sensible defaults, no unknown fields', () => {
  const o = createOfferSchema.parse({ vehicleId: uuid, priceCentimes: 150000 });
  assert.equal(o.validHours, 48);
  assert.equal(o.includesLoading, false);
  assert.equal(createOfferSchema.safeParse({ vehicleId: uuid, priceCentimes: 1500.5 }).success, false);
  assert.equal(createOfferSchema.safeParse({ vehicleId: uuid, priceCentimes: 50 }).success, false);
  assert.equal(createOfferSchema.safeParse({ vehicleId: uuid, priceCentimes: 150000, status: 'ACCEPTED' }).success, false);
  assert.equal(createOfferSchema.safeParse({ vehicleId: uuid, priceCentimes: 150000, currency: 'EUR' }).success, false);
  assert.equal(counterOfferSchema.safeParse({ priceCentimes: 120000 }).success, true);
  assert.equal(reviseOfferSchema.safeParse({ message: 'only a message' }).success, false);
  assert.equal(reviseOfferSchema.safeParse({ priceCentimes: 130000 }).success, true);
});

test('trips: origin and destination differ, times ordered', () => {
  const base = { vehicleId: uuid, originCityId: 1, destinationCityId: 2, departureDate: '2027-01-10', capacityKg: 800 };
  assert.equal(createTripSchema.parse(base).isReturn, false);
  assert.equal(createTripSchema.safeParse({ ...base, destinationCityId: 1 }).success, false);
  assert.equal(createTripSchema.safeParse({ ...base, departureTimeFrom: '18:00', departureTimeTo: '08:00' }).success, false);
  assert.equal(createTripSchema.safeParse({ ...base, capacityKg: 0 }).success, false);
});
