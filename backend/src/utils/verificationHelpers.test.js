import { describe, expect, it } from 'vitest';
import { buildVerificationState } from './verificationHelpers.js';

const row = (documentType, status) => ({ id: `${documentType}-${status}`, documentType, status, createdAt: new Date() });

describe('document verification requirements', () => {
    it('requires verified Aadhaar and PAN for an account', () => {
        expect(buildVerificationState([row('AADHAAR', 'VERIFIED')]).isFullyVerified).toBe(false);
        expect(buildVerificationState([row('AADHAAR', 'VERIFIED'), row('PAN', 'PENDING')]).isFullyVerified).toBe(false);
        expect(buildVerificationState([row('AADHAAR', 'VERIFIED'), row('PAN', 'VERIFIED')]).isFullyVerified).toBe(true);
    });

    it('requires a separately verified driving licence for self-drive eligibility', () => {
        expect(buildVerificationState([row('AADHAAR', 'VERIFIED'), row('PAN', 'VERIFIED')])).toMatchObject({
            isFullyVerified: true,
            isDriverVerified: false,
            hasMissingDriverLicense: true,
        });
        expect(buildVerificationState([row('DL', 'VERIFIED')]).isDriverVerified).toBe(true);
    });
});
