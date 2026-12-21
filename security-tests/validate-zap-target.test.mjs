import assert from 'node:assert/strict';
import test from 'node:test';
import { validateZapTarget } from './validate-zap-target.mjs';

test('accepts owned staging hosts and paths', () => {
  assert.equal(validateZapTarget('https://staging.pickandsync.com/'), 'https://staging.pickandsync.com/');
  assert.equal(validateZapTarget('https://api.staging.pickandsync.com/app'), 'https://api.staging.pickandsync.com/app');
});

for (const target of [
  'https://pickandsync.com/',
  'https://api.pickandsync.com/',
  'http://staging.pickandsync.com/',
  'https://staging.pickandsync.com.attacker.test/',
  'https://user@staging.pickandsync.com/',
  'https://staging.pickandsync.com:8443/',
  'https://staging.pickandsync.com/?x=1',
  'https://staging.pickandsync.com/#x',
  'not a url',
]) {
  test(`rejects unsafe or malformed target: ${target}`, () => {
    assert.throws(() => validateZapTarget(target));
  });
}
