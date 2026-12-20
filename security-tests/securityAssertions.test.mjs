import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasValidSeededAuth,
  sharePreviewEscapesPayload,
  walletBalanceUnchanged,
  writePreservedField,
} from './securityAssertions.mjs';

test('a security run requires the seeded user to authenticate successfully', () => {
  assert.equal(hasValidSeededAuth({ status: 200, json: { user: { id: 'attacker' } } }, 'attacker'), true);
  assert.equal(hasValidSeededAuth({ status: 401 }, 'attacker'), false);
  assert.equal(hasValidSeededAuth({ status: 200, json: { user: { id: 'other' } } }, 'attacker'), false);
});

test('mass-assignment checks fail when the update or state read is unavailable', () => {
  assert.equal(writePreservedField(200, 'USER', 'USER'), true);
  assert.equal(writePreservedField(401, undefined, 'USER'), false);
  assert.equal(writePreservedField(500, undefined, 'USER'), false);
  assert.equal(writePreservedField(200, 'ADMIN', 'USER'), false);
});

test('XSS checks require a successful share preview with the payload absent', () => {
  assert.equal(sharePreviewEscapesPayload(200, '<p>safe</p>', '<script>attack</script>'), true);
  assert.equal(sharePreviewEscapesPayload(404, '', '<script>attack</script>'), false);
  assert.equal(sharePreviewEscapesPayload(200, '<script>attack</script>', '<script>attack</script>'), false);
});

test('forged-payment checks need successful finite wallet reads before and after', () => {
  assert.equal(walletBalanceUnchanged({ status: 200, balance: 10 }, { status: 200, balance: 10 }), true);
  assert.equal(walletBalanceUnchanged({ status: 401 }, { status: 401 }), false);
  assert.equal(walletBalanceUnchanged({ status: 200, balance: 10 }, { status: 500 }), false);
  assert.equal(walletBalanceUnchanged({ status: 200, balance: 10 }, { status: 200, balance: 11 }), false);
});
