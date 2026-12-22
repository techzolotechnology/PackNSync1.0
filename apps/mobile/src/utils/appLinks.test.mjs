import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppLink } from './appLinks.mjs';

test('reads an app-aware trip invite and safely decodes its invite code', () => {
  assert.deepEqual(readAppLink('https://go.pickandsync.com/a/t/trip-42?invite=ABC23'), {
    screen: 'trips', tripId: 'trip-42', inviteCode: 'ABC23',
  });
});

test('reads a public trip link without an invite code', () => {
  assert.deepEqual(readAppLink('https://go.pickandsync.com/a/t/trip-42'), {
    screen: 'trips', tripId: 'trip-42', inviteCode: null,
  });
});

test('keeps the existing wallet callback and rejects unrelated or malformed links', () => {
  assert.deepEqual(readAppLink('packandsync://wallet?order_id=order-42'), { screen: 'wallet', orderId: 'order-42' });
  assert.equal(readAppLink('https://pickandsync.com/trips/trip-42'), null);
  assert.equal(readAppLink('https://go.pickandsync.com/a/t/%2Fadmin'), null);
  assert.equal(readAppLink('packandsync://wallet?order_id=%ZZ'), null);
});
