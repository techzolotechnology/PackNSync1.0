import { describe, expect, it } from 'vitest';
import { deleteVerificationAsset, legacyRcStorageKey, legacyVerificationStorageKey } from './verificationAssets.js';

describe('private verification asset deletion', () => {
    it('keeps cleanup failures visible to the durable retry queue', async () => {
        await expect(deleteVerificationAsset('local-verification:../outside.jpg')).rejects.toThrow('could not be identified');
        await expect(deleteVerificationAsset('unexpected-provider-key')).rejects.toThrow('could not be identified');
    });

    it('treats an absent storage key as an already-cleaned asset', async () => {
        await expect(deleteVerificationAsset(null)).resolves.toBeUndefined();
    });

    it('only converts known legacy private file routes with safe generated filenames', () => {
        expect(legacyVerificationStorageKey('/api/admin/verification-files/1234567890_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg'))
            .toBe('local-verification:1234567890_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg');
        expect(legacyRcStorageKey('/api/admin/rc-files/550e8400-e29b-41d4-a716-446655440000_AB12_1700000000000.png'))
            .toBe('local-rc:550e8400-e29b-41d4-a716-446655440000_AB12_1700000000000.png');
        expect(legacyRcStorageKey('/api/admin/rc-files/../../outside.png')).toBeNull();
        expect(legacyVerificationStorageKey('https://evil.invalid/document.jpg')).toBeNull();
    });
});
