import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { sanitizeVerificationUpload } from './verificationUpload.middleware.js';

async function syntheticAadhaarImage() {
    const image = Buffer.from('<svg width="1400" height="420" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><text x="60" y="250" font-family="Arial" font-size="80" fill="black">1234 5678 9012</text></svg>');
    return sharp(image).png().toBuffer();
}

describe('bundled Aadhaar OCR integration', () => {
    it('rejects a visible synthetic Aadhaar number and accepts the same image after masking', async () => {
        const visibleImage = await syntheticAadhaarImage();
        await expect(sanitizeVerificationUpload(visibleImage, [
            { x: 0.01, y: 0.01, width: 0.1, height: 0.1 },
            { x: 0.85, y: 0.85, width: 0.1, height: 0.1 },
        ])).rejects.toMatchObject({ statusCode: 400 });
        const maskedImage = await syntheticAadhaarImage();
        const sanitizedImage = await sanitizeVerificationUpload(maskedImage, [
            { x: 0.03, y: 0.4, width: 0.85, height: 0.3 },
            { x: 0.85, y: 0.85, width: 0.1, height: 0.1 },
        ]);
        expect((await sharp(sanitizedImage).metadata()).format).toBe('jpeg');
    }, 30000);
});
