import { describe, expect, it } from 'vitest';
import {
  hasValidSeededAuth,
  sharePreviewEscapesPayload,
  walletBalanceUnchanged,
  writePreservedField,
} from './securityAssertions.mjs';

describe('security assertion reliability', () => {
  it('requires the seeded user to authenticate successfully', () => {
    expect(hasValidSeededAuth({ status: 200, json: { user: { id: 'attacker' } } }, 'attacker')).toBe(true);
    expect(hasValidSeededAuth({ status: 401 }, 'attacker')).toBe(false);
    expect(hasValidSeededAuth({ status: 200, json: { user: { id: 'other' } } }, 'attacker')).toBe(false);
  });

  it('fails mass-assignment checks when the write or state read is unavailable', () => {
    expect(writePreservedField(200, 'USER', 'USER')).toBe(true);
    expect(writePreservedField(401, undefined, 'USER')).toBe(false);
    expect(writePreservedField(500, undefined, 'USER')).toBe(false);
    expect(writePreservedField(200, 'ADMIN', 'USER')).toBe(false);
  });

  it('requires a successful HTML share preview with the XSS payload absent', () => {
    expect(sharePreviewEscapesPayload(200, '<meta property="og:title"><p>safe</p>', '<script>attack</script>')).toBe(true);
    expect(sharePreviewEscapesPayload(404, '', '<script>attack</script>')).toBe(false);
    expect(sharePreviewEscapesPayload(302, '', '<script>attack</script>')).toBe(false);
    expect(sharePreviewEscapesPayload(200, '<p>not a preview</p>', '<script>attack</script>')).toBe(false);
    expect(sharePreviewEscapesPayload(200, '<script>attack</script>', '<script>attack</script>')).toBe(false);
  });

  it('requires successful finite wallet reads before and after a forged payment', () => {
    expect(walletBalanceUnchanged({ status: 200, balance: 10 }, { status: 200, balance: 10 })).toBe(true);
    expect(walletBalanceUnchanged({ status: 401 }, { status: 401 })).toBe(false);
    expect(walletBalanceUnchanged({ status: 200, balance: 10 }, { status: 500 })).toBe(false);
    expect(walletBalanceUnchanged({ status: 200, balance: 10 }, { status: 200, balance: 11 })).toBe(false);
  });
});
