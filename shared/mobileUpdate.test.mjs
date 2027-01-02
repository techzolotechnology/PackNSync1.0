import { describe, expect, it } from 'vitest';
import { availableUpdate, STORE_APPS } from './mobileUpdate.mjs';

const manifest = { schemaVersion: 1, android: {
  customer: { packageName: STORE_APPS.customer, versionCode: 20, url: 'https://evil.invalid' },
  host: { packageName: STORE_APPS.host, versionCode: 21 }
}};
describe('optional mobile update verification', () => {
  it('opens only the fixed Play listing for a newer customer binary', () => {
    expect(availableUpdate(manifest, 'customer', STORE_APPS.customer, '19')).toEqual({
      versionCode: 20, playUrl: 'https://play.google.com/store/apps/details?id=com.packandsync.app'
    });
  });
  it('independently checks Host package', () => {
    expect(availableUpdate(manifest, 'host', STORE_APPS.host, '20')?.playUrl).toBe('https://play.google.com/store/apps/details?id=com.pickandsync.host');
  });
  it('does not prompt current or newer binary', () => {
    expect(availableUpdate(manifest, 'customer', STORE_APPS.customer, '20')).toBeNull();
    expect(availableUpdate(manifest, 'customer', STORE_APPS.customer, 21)).toBeNull();
  });
  it('rejects Expo Go, wrong package, missing code and unrecognized manifests', () => {
    expect(availableUpdate(manifest, 'customer', 'host.exp.exponent', '19')).toBeNull();
    expect(availableUpdate(manifest, 'host', STORE_APPS.customer, '19')).toBeNull();
    expect(availableUpdate(manifest, 'customer', STORE_APPS.customer, null)).toBeNull();
    expect(availableUpdate({schemaVersion:2}, 'customer', STORE_APPS.customer, 19)).toBeNull();
  });
  it('fails closed on malformed, swapped and untrusted build codes', () => {
    for (const code of ['20text', -2, 20.1, 0, '99999999999999999']) {
      expect(availableUpdate({...manifest,android:{customer:{packageName:STORE_APPS.customer,versionCode:code}}},'customer',STORE_APPS.customer,'19')).toBeNull();
    }
    expect(availableUpdate({...manifest,android:{customer:{packageName:STORE_APPS.host,versionCode:20}}},'customer',STORE_APPS.customer,'19')).toBeNull();
  });
});