import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginSchema, parseIdentifier, registerSchema } from './auth';

test('register: normalises phone and email, defaults role and locale', () => {
  const r = registerSchema.parse({ fullName: ' Youssef ', phone: '06 12 34 56 78', email: 'A@Example.MA', password: 'a-long-password' });
  assert.equal(r.fullName, 'Youssef');
  assert.equal(r.phone, '+212612345678');
  assert.equal(r.email, 'a@example.ma');
  assert.equal(r.role, 'CUSTOMER');
  assert.equal(r.locale, 'ar');
});

test('register: requires phone or email', () => {
  assert.equal(registerSchema.safeParse({ fullName: 'Youssef', password: 'a-long-password' }).success, false);
});

test('register: refuses privileged roles and unknown fields', () => {
  const base = { fullName: 'Youssef', phone: '0612345678', password: 'a-long-password' };
  assert.equal(registerSchema.safeParse({ ...base, role: 'ADMIN' }).success, false);
  assert.equal(registerSchema.safeParse({ ...base, role: 'COMPANY' }).success, false);
  assert.equal(registerSchema.safeParse({ ...base, status: 'ACTIVE' }).success, false);
  assert.equal(registerSchema.safeParse({ ...base, role: 'CARRIER' }).success, true);
});

test('register: enforces password length', () => {
  assert.equal(registerSchema.safeParse({ fullName: 'Youssef', phone: '0612345678', password: 'short' }).success, false);
});

test('parseIdentifier distinguishes phone and email', () => {
  assert.deepEqual(parseIdentifier('0612345678'), { kind: 'phone', value: '+212612345678' });
  assert.deepEqual(parseIdentifier(' Me@Mail.com '), { kind: 'email', value: 'me@mail.com' });
  assert.equal(parseIdentifier('nonsense'), null);
  assert.equal(loginSchema.safeParse({ identifier: '0612345678', password: 'x' }).success, true);
});
