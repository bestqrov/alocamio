import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVehicleSchema, inviteMemberSchema, normalizePlate, reviewDecisionSchema, updateVehicleSchema } from './fleet';

const base = { category: 'CAMIONNETTE', plateNumber: '12345 أ 6', maxWeightKg: 3500, cargoLengthCm: 430, cargoWidthCm: 200, cargoHeightCm: 210 } as const;

test('normalises Moroccan plates', () => {
  assert.equal(normalizePlate(' 12345 | أ | 6 '), '12345-أ-6');
  assert.equal(normalizePlate('ww-123456'), 'WW-123456');
  assert.equal(createVehicleSchema.safeParse({ ...base, plateNumber: '<script>' }).success, false);
});

test('vehicle capacity must be a positive integer within physical limits', () => {
  assert.equal(createVehicleSchema.safeParse(base).success, true);
  for (const maxWeightKg of [0, -5, 12.5, 100_000]) {
    assert.equal(createVehicleSchema.safeParse({ ...base, maxWeightKg }).success, false, String(maxWeightKg));
  }
});

test('temperatures require refrigeration and a valid range', () => {
  assert.equal(createVehicleSchema.safeParse({ ...base, minTempC: 2, maxTempC: 8 }).success, false);
  assert.equal(createVehicleSchema.safeParse({ ...base, refrigerated: true, minTempC: 8, maxTempC: 2 }).success, false);
  assert.equal(createVehicleSchema.safeParse({ ...base, refrigerated: true, minTempC: 2, maxTempC: 8 }).success, true);
  assert.equal(createVehicleSchema.safeParse({ ...base, category: 'REFRIGERATED_TRUCK' }).success, false);
});

test('vehicle input refuses server-controlled fields', () => {
  assert.equal(createVehicleSchema.safeParse({ ...base, status: 'VERIFIED' }).success, false);
  assert.equal(updateVehicleSchema.safeParse({ ownerUserId: 'x' }).success, false);
});

test('members cannot be invited as OWNER; rejections need a reason', () => {
  assert.equal(inviteMemberSchema.safeParse({ identifier: '0612345678', role: 'OWNER' }).success, false);
  assert.equal(inviteMemberSchema.safeParse({ identifier: '0612345678', role: 'DRIVER' }).success, true);
  assert.equal(reviewDecisionSchema.safeParse({ decision: 'reject' }).success, false);
  assert.equal(reviewDecisionSchema.safeParse({ decision: 'approve' }).success, true);
});
