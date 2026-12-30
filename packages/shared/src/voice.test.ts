import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFromText, normalizeText, whatsappLink } from './voice';

const TODAY = '2026-12-25'; // a Friday

test('normalizes Arabic letter variants and accents', () => {
  assert.equal(normalizeText('Fès  الدّار البيضاء'), 'fes الدار البيضاء');
  assert.equal(normalizeText('مدينة'), 'مدينه');
});

test('Darija request: cities with direction, date, weight, vehicle', () => {
  const e = extractFromText('بغيت نصيفط جوج طن ديال السيمة من كازا لمراكش غدا فكاميو', TODAY);
  assert.equal(e.intent?.value, 'request');
  assert.deepEqual(e.pickupCity, { value: 'casablanca', confidence: 'high' });
  assert.deepEqual(e.dropoffCity, { value: 'marrakech', confidence: 'high' });
  assert.deepEqual(e.date, { value: '2026-12-26', confidence: 'high' });
  assert.deepEqual(e.weightKg, { value: 2000, confidence: 'high' });
  assert.equal(e.vehicleCategory?.value, 'TRUCK');
  assert.ok(e.cargoCategories.includes('CONSTRUCTION_MATERIALS'));
  assert.deepEqual(e.unclear, []);
});

test('French request with numeric date and kg', () => {
  const e = extractFromText("J'ai besoin de transporter 500 kg de cartons de Rabat à Fès le 12/01", TODAY);
  assert.equal(e.intent?.value, 'request');
  assert.equal(e.pickupCity?.value, 'rabat');
  assert.equal(e.dropoffCity?.value, 'fes');
  assert.equal(e.date?.value, '2027-01-12');
  assert.equal(e.weightKg?.value, 500);
  assert.ok(e.cargoCategories.includes('PARCELS'));
});

test('Latin-script Darija trip: empty return truck', () => {
  const e = extractFromText('ana raje3 khawi mn agadir l casa nhar ssebt, camion 10 tonnes', TODAY);
  assert.equal(e.intent?.value, 'trip');
  assert.equal(e.isReturn, true);
  assert.equal(e.vehicleEmpty, true);
  assert.equal(e.pickupCity?.value, 'agadir');
  assert.equal(e.dropoffCity?.value, 'casablanca');
  assert.equal(e.date?.value, '2026-12-26');
  assert.equal(e.weightKg?.value, 10000);
});

test('two cities without direction are only suggestions', () => {
  const e = extractFromText('طنجة تطوان', TODAY);
  assert.equal(e.pickupCity?.confidence, 'low');
  assert.equal(e.dropoffCity?.confidence, 'low');
  assert.ok(e.unclear.includes('cities_without_direction'));
});

test('one explicit direction fixes the other end', () => {
  const e = extractFromText('كازا لفاس', TODAY);
  assert.equal(e.pickupCity?.value, 'casablanca');
  assert.equal(e.dropoffCity?.value, 'fes');
  assert.equal(e.pickupCity?.confidence, 'high');
});

test('never guesses: no city, conflicting dates and weights are flagged', () => {
  const e = extractFromText('بغيت نصيفط شي حاجة غدا ولا بعد غدا، طن ولا جوج طن', TODAY);
  assert.equal(e.pickupCity, null);
  assert.equal(e.dropoffCity, null);
  assert.equal(e.date, null);
  assert.equal(e.weightKg, null);
  assert.ok(e.unclear.includes('no_city_found'));
  assert.ok(e.unclear.includes('several_dates'));
  assert.ok(e.unclear.includes('several_weights'));
});

test('naming today\'s weekday is low confidence', () => {
  const e = extractFromText('من الرباط الى سلا نهار الجمعة', TODAY);
  assert.equal(e.date?.value, '2027-01-01');
  assert.equal(e.date?.confidence, 'low');
});

test('impossible date is flagged, not invented', () => {
  const e = extractFromText('de casa a rabat le 31/02', TODAY);
  assert.equal(e.date, null);
  assert.ok(e.unclear.includes('date_unclear'));
});

test('"frigo" is ambiguous between the appliance and a refrigerated truck', () => {
  const e = extractFromText('بغيت نصيفط فريكو من فاس لمكناس', TODAY);
  assert.ok(e.unclear.includes('fridge_or_refrigerated'));
  assert.equal(e.vehicleCategory, null);
});

test('one and a half tons', () => {
  assert.equal(extractFromText('طن ونص', TODAY).weightKg?.value, 1500);
  assert.equal(extractFromText('1,5 tonne', TODAY).weightKg?.value, 1500);
});

test('a bare unit is only a suggestion; unknown number words are not guessed', () => {
  assert.deepEqual(extractFromText('بغيت نصيفط طن ديال الخضرة من اكادير لكازا', TODAY).weightKg, { value: 1000, confidence: 'low' });
  const e = extractFromText('حداش طن من فاس لطنجة', TODAY);
  assert.equal(e.weightKg, null);
  assert.ok(e.unclear.includes('weight_unclear'));
  assert.equal(extractFromText('vingt tonnes', TODAY).weightKg, null);
});

test('whatsapp link encodes text and strips the plus sign', () => {
  assert.equal(whatsappLink('+212612345678', 'Salam & bonjour'), 'https://wa.me/212612345678?text=Salam%20%26%20bonjour');
  assert.equal(whatsappLink(null, 'x'), 'https://wa.me/?text=x');
});

test('fish, trailers, motorcycles and Agadir suburbs are understood', () => {
  const say = (s: string) => extractFromText(s, '2026-12-30');
  assert.deepEqual(say('بغيت نصيفط الحوت من أكادير لكازا').cargoCategories, ['FISH_SEAFOOD']);
  assert.deepEqual(say('je veux envoyer des fruits de mer').cargoCategories, ['FISH_SEAFOOD']);
  assert.deepEqual(say('je veux envoyer des fruits').cargoCategories, ['FRESH_PRODUCE']);
  assert.equal(say('عندي رموك خاوي').vehicleCategory?.value, 'SEMI_TRAILER');
  assert.equal(say('besoin d une moto').vehicleCategory?.value, 'MOTORCYCLE');
  assert.equal(say('بغيت نصيفط من أيت ملول لمراكش').pickupCity?.value, 'ait-melloul');
});
