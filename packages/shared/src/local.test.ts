import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cargoFit, cityOfPlace, inWorkArea, purposeOf } from './rules';
import { CARGO_CATEGORIES, PURPOSE_CATEGORIES } from './constants';
import { createWorkAreaSchema } from './offers';
import { notificationPath, notificationText } from './notification-texts';

const agadir = { slug: 'agadir', zone: 'agadir', lat: 30.4278, lng: -9.5981 };
const aitMelloul = { slug: 'ait-melloul', zone: 'agadir', lat: 30.3342, lng: -9.4972 };
const taroudant = { slug: 'taroudant', zone: 'taroudant', lat: 30.4703, lng: -8.877 };
const cities = [agadir, aitMelloul, taroudant];

test('a place keeps the chosen city inside its zone, and takes the nearest one outside it', () => {
  const inAitMelloul = { lat: 30.335, lng: -9.5 };
  assert.equal(cityOfPlace(cities, agadir, inAitMelloul), agadir);
  assert.equal(cityOfPlace(cities, null, inAitMelloul), aitMelloul);
  assert.equal(cityOfPlace(cities, agadir, { lat: 30.47, lng: -8.88 }), taroudant);
  assert.equal(cityOfPlace(cities, agadir, { lat: 35.7, lng: -5.8 }), null);
});

test('a work area covers its radius, and intercity loads only when asked for', () => {
  const area = { city: agadir, radiusKm: 20, intercity: false };
  assert.ok(inWorkArea(area, { pickup: aitMelloul, serviceType: 'LOCAL_TRANSPORT' }));
  assert.ok(inWorkArea(area, { pickup: aitMelloul, serviceType: 'MOTO_DELIVERY' }));
  assert.ok(!inWorkArea({ ...area, radiusKm: 10 }, { pickup: aitMelloul, serviceType: 'LOCAL_TRANSPORT' }));
  assert.ok(!inWorkArea(area, { pickup: aitMelloul, serviceType: 'INTERCITY' }));
  assert.ok(inWorkArea({ ...area, intercity: true }, { pickup: aitMelloul, serviceType: 'INTERCITY' }));
});

test('work area distances come from the list only', () => {
  assert.equal(createWorkAreaSchema.parse({ cityId: 1 }).radiusKm, 20);
  assert.ok(!createWorkAreaSchema.safeParse({ cityId: 1, radiusKm: 7 }).success);
});

test('every cargo category belongs to exactly one purpose, the new ones included', () => {
  assert.deepEqual(Object.values(PURPOSE_CATEGORIES).flat().sort(), [...CARGO_CATEGORIES].sort());
  assert.equal(purposeOf('DOCUMENTS'), 'PARCEL');
  assert.equal(purposeOf('SHOPPING'), 'SHOPPING');
});

test('a motorcycle takes documents and shopping, a tipper does not', () => {
  const item = { category: 'SHOPPING' as const, description: 'x', quantity: 1, quantityUnit: 'BAG' as const, weightKg: 6, requiresRefrigeration: false };
  assert.ok(cargoFit({ category: 'MOTORCYCLE', status: 'VERIFIED', maxWeightKg: 50, refrigerated: false }, { items: [item] }).fits);
  assert.ok(!cargoFit({ category: 'TRUCK', bodyType: 'TIPPER', status: 'VERIFIED', maxWeightKg: 9000, refrigerated: false }, { items: [{ ...item, category: 'DOCUMENTS' }] }).fits);
});

test('the alert says from where to where and opens the request', () => {
  const data = { requestId: 'r1', fromAr: 'أيت ملول', toAr: 'أكادير' };
  assert.equal(notificationText('ar', 'cargo.nearby', data), 'طلب جديد في منطقة عملك: من أيت ملول إلى أكادير');
  assert.equal(notificationPath('ar', data), '/ar/requests/r1');
});
