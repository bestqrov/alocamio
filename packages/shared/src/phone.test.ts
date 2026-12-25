import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMoroccanPhone } from './phone';

test('normalises common Moroccan formats to E.164', () => {
  for (const input of ['0612345678', '06 12 34 56 78', '+212612345678', '00212612345678', '212612345678', '06-12-34-56-78']) {
    assert.equal(normalizeMoroccanPhone(input), '+212612345678', input);
  }
  assert.equal(normalizeMoroccanPhone('0522123456'), '+212522123456');
});

test('rejects invalid numbers', () => {
  for (const input of ['', '061234567', '06123456789', '0112345678', '+33612345678', 'abc', '+212012345678']) {
    assert.equal(normalizeMoroccanPhone(input), null, input);
  }
});
