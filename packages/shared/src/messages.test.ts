import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redactMessage } from './rules';
import { resetPasswordSchema, sendMessageSchema } from './messages';
import { notificationPath, notificationText } from './notification-texts';

test('contact details never get through before a booking', () => {
  assert.equal(redactMessage('Appelez 06 12 34 56 78'), 'Appelez •••');
  assert.equal(redactMessage('رقمي ٠٦١٢٣٤٥٦٧٨'), 'رقمي •••');
  assert.equal(redactMessage('wa.me/212612345678'), 'wa.me/•••');
  assert.equal(redactMessage('ecris a ali@mail.ma'), 'ecris a •••');
});

test('a number cut into several messages is stopped', () => {
  assert.equal(redactMessage('0612'), '0612');
  assert.equal(redactMessage('345678', ['0612']), '•••');
  assert.equal(redactMessage('5678', ['سلام', '٠٦١٢', '34']), '•••');
  assert.equal(redactMessage('612345678', ['+212']), '•••');
});

test('prices, weights, dates and times are left alone', () => {
  for (const s of ['1500 درهم', '1500', 'le 12/01 à 8h30', '3 m x 2 m, 450 kg']) assert.equal(redactMessage(s, ['1200', '1300']), s);
  assert.equal(redactMessage('1300', ['1200', '1100']), '1300');
});

test('the reset code may be typed in groups or in Arabic digits; an empty message is refused', () => {
  const base = { identifier: '0612345678', newPassword: 'a-new-long-password' };
  assert.equal(resetPasswordSchema.parse({ ...base, code: '1234 5678' }).code, '12345678');
  assert.equal(resetPasswordSchema.parse({ ...base, code: '١٢٣٤٥٦٧٨' }).code, '12345678');
  assert.ok(!resetPasswordSchema.safeParse({ ...base, code: '1234567' }).success);
  assert.ok(!resetPasswordSchema.safeParse({ ...base, code: '12345678', newPassword: 'short' }).success);
  assert.ok(!sendMessageSchema.safeParse({ text: '   ' }).success);
});

test('a message notice opens its conversation and says nothing of its content', () => {
  assert.equal(notificationPath('ar', { conversationId: 'x' }), '/ar/messages/x');
  assert.equal(notificationText('fr', 'message.received', { conversationId: 'x' }), 'Vous avez reçu un nouveau message');
});
