import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOTIFICATION_TYPES } from './constants';
import { NOTIFICATION_TEXTS, notificationPath, notificationText } from './notification-texts';
import { isPushEndpoint } from './notifications';
import { createAvailabilitySchema, createOfferSchema, createTripSchema, updateAvailabilitySchema } from './offers';
import { availabilityProblems, geoKm, moroccoTime, nearestCity, peakLoad, tripExpired } from './rules';

const at = (s: string) => new Date(s);
const uuid = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

test('a trip ends after its last possible day, or that day after its latest departure time', () => {
  const trip = { departureDate: '2026-12-30', flexibleDays: 1, departureTimeTo: '14:00' };
  assert.equal(tripExpired(trip, at('2026-12-30T20:00:00Z')), false);
  assert.equal(tripExpired(trip, at('2026-12-31T14:00:00Z')), false);
  assert.equal(tripExpired(trip, at('2026-12-31T14:01:00Z')), true);
  assert.equal(tripExpired({ ...trip, departureTimeTo: null }, at('2026-12-31T23:59:00Z')), false);
  assert.equal(tripExpired({ ...trip, departureTimeTo: null }, at('2027-01-01T00:00:00Z')), true);
  assert.equal(moroccoTime(at('2026-12-31T00:05:00Z')), '00:05');
});

test('capacity counts per stretch of road', () => {
  const loads = [
    { from: 0, to: 0.4, kg: 1000 },
    { from: 0.4, to: 1, kg: 800 },
  ];
  assert.equal(peakLoad([]), 0);
  // Unloaded where the next one is loaded: never both on board.
  assert.equal(peakLoad(loads), 1000);
  assert.equal(peakLoad(loads, 0.4, 1), 800);
  assert.equal(peakLoad(loads, 0.2, 0.6), 1000);
  assert.equal(peakLoad([...loads, { from: 0.3, to: 0.5, kg: 100 }]), 1100);
  // Older bookings, and loads whose cities are not in the travel order, take the whole route.
  assert.equal(peakLoad([...loads, { from: null, to: null, kg: 50 }], 0.5, 0.6), 850);
  assert.equal(peakLoad([{ from: 0.7, to: 0.2, kg: 60 }]), 60);
});

test('an available vehicle: active, dates, capacity and cargo', () => {
  const now = at('2026-12-30T10:00:00Z');
  const a = { status: 'ACTIVE', availableFrom: now, availableUntil: at('2026-12-31T10:00:00Z'), capacityKg: 1000, reservedKg: 400, acceptedCategories: [] as string[] };
  const load = { pickupDate: '2026-12-31', flexibleDays: 0, totalWeightKg: 600, categories: ['FURNITURE'] };
  assert.deepEqual(availabilityProblems(a, load, now), []);
  assert.deepEqual(availabilityProblems(a, { ...load, pickupDate: '2027-01-02', flexibleDays: 1 }, now), ['availability_date_mismatch']);
  assert.deepEqual(availabilityProblems(a, { ...load, pickupDate: '2027-01-02', flexibleDays: 2 }, now), []);
  assert.deepEqual(availabilityProblems({ ...a, availableFrom: at('2026-12-31T00:00:00Z') }, { ...load, pickupDate: '2026-12-30' }, now), ['availability_date_mismatch']);
  assert.deepEqual(availabilityProblems(a, { ...load, totalWeightKg: 601 }, now), ['availability_capacity_exceeded']);
  assert.deepEqual(availabilityProblems({ ...a, acceptedCategories: ['FOOD'] }, load, now), ['availability_category_not_accepted']);
  assert.deepEqual(availabilityProblems(a, load, a.availableUntil), ['availability_not_active']);
  assert.deepEqual(availabilityProblems({ ...a, status: 'ENDED' }, load, now), ['availability_not_active']);
});

test('nearest city to a position', () => {
  const marrakech = { slug: 'marrakech', lat: 31.6295, lng: -7.9811 };
  const agadir = { slug: 'agadir', lat: 30.4278, lng: -9.5981 };
  assert.ok(Math.abs(geoKm(marrakech, agadir) - 204) < 5);
  assert.equal(nearestCity([agadir, marrakech], { lat: 31.7, lng: -8 })?.city.slug, 'marrakech');
  assert.equal(nearestCity([], marrakech), null);
});

test('announcing a vehicle, a trip with its way back, an offer from one source', () => {
  const base = { vehicleId: uuid, cityId: 1 };
  assert.deepEqual(createAvailabilitySchema.parse(base), { ...base, maxDetourKm: 30, acceptedCategories: [], hours: 24 });
  assert.equal(createAvailabilitySchema.safeParse({ ...base, destinationCityId: 1 }).success, false);
  assert.equal(createAvailabilitySchema.safeParse({ ...base, lat: 31 }).success, false);
  assert.equal(createAvailabilitySchema.safeParse({ ...base, maxDetourKm: 101 }).success, false);
  assert.equal(updateAvailabilitySchema.safeParse({}).success, false);
  assert.equal(updateAvailabilitySchema.safeParse({ hours: 24 }).success, true);

  const trip = { vehicleId: uuid, originCityId: 1, destinationCityId: 2, departureDate: '2027-01-05', capacityKg: 100 };
  assert.equal(createTripSchema.parse(trip).acceptsAlongRoute, true);
  assert.equal(createTripSchema.safeParse({ ...trip, returnDate: '2027-01-04' }).success, false);
  assert.equal(createTripSchema.safeParse({ ...trip, returnDate: '2027-01-05' }).success, true);

  const offer = { vehicleId: uuid, priceCentimes: 100_000 };
  assert.equal(createOfferSchema.safeParse({ ...offer, tripId: uuid, availabilityId: uuid }).success, false);
  assert.equal(createOfferSchema.safeParse({ ...offer, tripId: null, availabilityId: uuid }).success, true);
});

test('notifications: every type has a text in both languages', () => {
  for (const type of NOTIFICATION_TYPES) {
    assert.ok(NOTIFICATION_TEXTS.ar[type]);
    assert.ok(NOTIFICATION_TEXTS.fr[type]);
  }
  const data = { requestId: 'r1', fromAr: 'مراكش', toAr: 'الرباط', fromFr: 'Marrakech', toFr: 'Rabat' };
  assert.match(notificationText('ar', 'cargo.match', data), /من مراكش إلى الرباط/);
  assert.match(notificationText('fr', 'cargo.match', data), /Marrakech → Rabat/);
  assert.equal(notificationPath('ar', data), '/ar/requests/r1');
  assert.equal(notificationPath('fr', { ...data, bookingId: 'b1' }), '/fr/bookings/b1');
});

test('phone notifications only go to the browsers’ own push services', () => {
  assert.equal(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(isPushEndpoint('https://web.push.apple.com/abc'), true);
  assert.equal(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x'), true);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evilpush.apple.com/x', 'https://fcm.googleapis.com:8443/x', 'https://127.0.0.1/x', 'x']) {
    assert.equal(isPushEndpoint(bad), false, bad);
  }
});
