import { describe, expect, it } from 'vitest';
import { hasAdequateMasks, isSafeAadhaarUpload } from './aadhaarRedaction.js';

describe('Aadhaar redaction upload guard', () => {
    it('requires separate substantial masks for the Aadhaar number and QR code', () => {
        const numberMask = { x: 0, y: 0, width: 0.4, height: 0.02 };
        const qrMask = { x: 0.6, y: 0.3, width: 0.2, height: 0.2 };
        expect(hasAdequateMasks([numberMask])).toBe(false);
        expect(hasAdequateMasks([numberMask, qrMask])).toBe(true);
        expect(hasAdequateMasks([numberMask, { ...qrMask, width: 0.01 }])).toBe(false);
    });

    it('requires separate masks for the number and QR code on the back', () => {
        const numberMask = { x: 0, y: 0, width: 0.4, height: 0.02 };
        const qrMask = { x: 0.6, y: 0.3, width: 0.2, height: 0.2 };
        expect(hasAdequateMasks([numberMask])).toBe(false);
        expect(hasAdequateMasks([numberMask, qrMask])).toBe(true);
    });

    it('allows only a generated JPEG explicitly marked as redacted', () => {
        const source = new File(['source'], 'aadhaar.png', { type: 'image/png' });
        const unmarkedJpeg = new File(['source'], 'aadhaar.jpg', { type: 'image/jpeg' });
        const redacted = new File(['redacted'], 'redacted.jpg', { type: 'image/jpeg' });
        Object.defineProperty(redacted, 'pickAndSyncRedactionMasks', { value: [
            { x: 0.1, y: 0.2, width: 0.4, height: 0.04 },
            { x: 0.6, y: 0.4, width: 0.2, height: 0.2 },
        ], configurable: true });
        Object.defineProperty(redacted, 'pickAndSyncRedacted', { value: true });
        expect(isSafeAadhaarUpload(source)).toBe(false);
        expect(isSafeAadhaarUpload(unmarkedJpeg)).toBe(false);
        expect(isSafeAadhaarUpload(redacted)).toBe(true);
        Object.defineProperty(redacted, 'pickAndSyncRedactionMasks', { value: [{ x: 0.1, y: 0.2, width: 0.4, height: 0.04 }] });
        expect(isSafeAadhaarUpload(redacted)).toBe(false);
    });
});
