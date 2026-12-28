import {describe,it,expect,vi} from 'vitest';
vi.mock('../backendConfig',()=>({WEBSITE_URL:'https://pickandsync.com'}));
import {classifyPaymentUrl,parseIntentUrl} from './payment.js';
describe('payment browser navigation',()=>{
 it('recognizes the actual app return and correct HTTPS site return',()=>{
  expect(classifyPaymentUrl('packandsync://wallet?order_id=fixture')).toEqual({action:'close',orderId:'fixture'});
  expect(classifyPaymentUrl('https://pickandsync.com/pay/done?order_id=fixture')).toEqual({action:'done',orderId:'fixture'});
  expect(classifyPaymentUrl('https://bank.example/checkout').action).toBe('allow');
 });
 it('blocks insecure and active schemes as well as non-payment external apps',()=>{
  for(const url of ['http://pickandsync.com/pay/done?order_id=fixture','javascript:alert(1)','data:text/html,fixture','file:///fixture','tel:123','intent://fixture#Intent;scheme=tel;end','https://name:pass@pickandsync.com/pay/done?order_id=fixture'])expect(classifyPaymentUrl(url).action).toBe('block');
  expect(classifyPaymentUrl('https://not-pickandsync.example/pay/done?order_id=fixture').action).toBe('allow');
 });
 it('supports UPI schemes and only safe Android intent fallback URLs',()=>{
  expect(classifyPaymentUrl('upi://pay?pa=fixture').action).toBe('external');
  expect(parseIntentUrl('intent://pay#Intent;scheme=upi;end').appUrl).toBe('upi://pay');
  expect(parseIntentUrl('intent://fixture#Intent;scheme=file;end')).toBeNull();
  expect(parseIntentUrl('intent://pay#Intent;scheme=upi;S.browser_fallback_url=http%3A%2F%2Fexample.com;end').fallbackUrl).toBeNull();
 });
});
