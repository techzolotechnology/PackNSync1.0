import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyPaymentUrl } from '../src/utils/paymentUrlPolicy.mjs';

const site = 'https://pickandsync.com';

test('blocks HTTP downgrade redirects from secure checkout', () => {
  assert.deepEqual(classifyPaymentUrl('http://pickandsync.com/pay/done?order_id=order-1', site), { action: 'block' });
  assert.deepEqual(classifyPaymentUrl('HTTP://issuer.example/3ds', site), { action: 'block' });
});

test('allows HTTPS checkout and issuer redirects', () => {
  assert.deepEqual(classifyPaymentUrl('https://issuer.example/3ds', site), { action: 'allow' });
});

test('recognizes only the expected PickAndSync payment return paths', () => {
  assert.deepEqual(classifyPaymentUrl('https://pickandsync.com/pay/done?order_id=order-1', site), { action: 'done', orderId: 'order-1' });
  assert.deepEqual(classifyPaymentUrl('https://pickandsync.com/pay/done?order_id=%E0%A4%A%A', site), { action: 'allow' });
  assert.deepEqual(classifyPaymentUrl('https://pickandsync.com/other?order_id=order-1', site), { action: 'allow' });
});

test('keeps app callbacks and UPI schemes in their existing handling paths', () => {
  assert.deepEqual(classifyPaymentUrl('packandsync://pay/done?order_id=order-1', site), { action: 'close', orderId: 'order-1' });
  assert.deepEqual(classifyPaymentUrl('upi://pay?pa=test@upi', site), { action: 'external' });
});
