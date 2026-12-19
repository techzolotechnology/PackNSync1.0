import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { sanitizeVerificationUpload } from './verificationUpload.middleware.js';

const files = new Set();

async function syntheticAadhaarImage() {
    const filePath = path.join(os.tmpdir(), `pickandsync-aadhaar-ocr-${Date.now()}-${Math.random().toString(16).slice(2)}.png`);
    files.add(filePath);
    const image = Buffer.from('<svg width="1400" height="420" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><text x="60" y="250" font-family="Arial" font-size="80" fill="black">1234 5678 9012</text></svg>');
    await sharp(image).png().toFile(filePath);
    return filePath;
}

afterEach(async () => {
    await Promise.all([...files].map((filePath) => fs.unlink(filePath).catch(() => {})));
    files.clear();
});

describe('bundled Aadhaar OCR integration', () => {
    it('rejects a visible synthetic Aadhaar number and accepts the same image after masking', async () => {
        const visibleImage = await syntheticAadhaarImage();
        await expect(sanitizeVerificationUpload(visibleImage, [
            { x: 0.01, y: 0.01, width: 0.1, height: 0.1 },
            { x: 0.85, y: 0.85, width: 0.1, height: 0.1 },
        ])).rejects.toMatchObject({ statusCode: 400 });
        expect(await fs.stat(visibleImage).catch(() => null)).toBeNull();

        const maskedImage = await syntheticAadhaarImage();
        await expect(sanitizeVerificationUpload(maskedImage, [
            { x: 0.03, y: 0.4, width: 0.85, height: 0.3 },
            { x: 0.85, y: 0.85, width: 0.1, height: 0.1 },
        ])).resolves.toBeUndefined();
        expect((await sharp(maskedImage).metadata()).format).toBe('jpeg');
    }, 30000);
});
