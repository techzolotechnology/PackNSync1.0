import assert from 'node:assert/strict';
import test from 'node:test';
import { readAppLink, shouldSuppressLaunchOffers } from '../src/deepLinks.mjs';

test('reads app trip links and invite codes', () => {
  assert.deepEqual(readAppLink('https://go.pickandsync.com/a/t/trip-42?invite=JOIN%2B42'), {
    screen: 'Trips', tripId: 'trip-42', inviteCode: 'JOIN+42',
  });
});

test('accepts legacy trip links', () => {
  assert.deepEqual(readAppLink('https://go.pickandsync.com/t/trip-42'), {
    screen: 'Trips', tripId: 'trip-42', inviteCode: null,
  });
});

test('malformed invite encoding does not throw or crash link handling', () => {
  assert.deepEqual(readAppLink('https://go.pickandsync.com/a/t/trip-42?invite=%E0%A4%A'), {
    screen: 'Trips', tripId: 'trip-42', inviteCode: null,
  });
});

test('safely parses payment return links', () => {
  assert.deepEqual(readAppLink('packandsync://wallet?order_id=order%2F42'), {
    screen: 'Wallet', orderId: 'order/42',
  });
  assert.deepEqual(readAppLink('packandsync://wallet?order_id=%E0%A4%A'), {
    screen: 'Wallet', orderId: null,
  });
});

test('ignores unrelated links', () => {
  assert.equal(readAppLink('https://example.com/a/t/trip-42'), null);
  assert.equal(readAppLink('packandsync://unknown'), null);
  assert.equal(readAppLink('not a URL'), null);
});

test('launch offers wait until startup links are checked and stay out of the way of a pending link', () => {
  assert.equal(shouldSuppressLaunchOffers(false, null), true);
  assert.equal(shouldSuppressLaunchOffers(true, { screen: 'Trips', tripId: 'trip-42' }), true);
  assert.equal(shouldSuppressLaunchOffers(true, null), false);
});
