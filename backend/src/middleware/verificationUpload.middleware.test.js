import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { sanitizeVerificationUpload, validateAadhaarRedactionMasks } from './verificationUpload.middleware.js';

const validMasks = [
    { x: 0.1, y: 0.2, width: 0.4, height: 0.1 },
    { x: 0.6, y: 0.4, width: 0.2, height: 0.2 },
];
const temporaryFiles = new Set();

afterEach(() => {
    for (const file of temporaryFiles) {
        if (fs.existsSync(file)) fs.unlinkSync(file);
        if (fs.existsSync(`${file}.sanitized`)) fs.unlinkSync(`${file}.sanitized`);
    }
    temporaryFiles.clear();
});

describe('Aadhaar upload redaction', () => {
    it('accepts only 2–8 finite, visible masks within the image', () => {
        expect(validateAadhaarRedactionMasks(JSON.stringify(validMasks))).toEqual(validMasks);
        expect(() => validateAadhaarRedactionMasks(JSON.stringify([validMasks[0]]))).toThrow(/number and QR code/);
        expect(() => validateAadhaarRedactionMasks(JSON.stringify([{ ...validMasks[0], x: 0.9 }]))).toThrow(/number and QR code/);
        expect(() => validateAadhaarRedactionMasks('not-json')).toThrow(/number and QR code/);
    });

    it('bakes the supplied opaque masks into the normalized stored JPEG', async () => {
        const file = path.join(os.tmpdir(), `kyc-mask-${Date.now()}-${Math.random().toString(16).slice(2)}.png`);
        temporaryFiles.add(file);
        await sharp({ create: { width: 100, height: 100, channels: 3, background: '#ff0000' } }).png().toFile(file);

        await sanitizeVerificationUpload(file, validMasks);

        expect((await sharp(file).metadata()).format).toBe('jpeg');
        const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
        const pixel = (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
        expect(Math.max(...pixel(20, 25))).toBeLessThan(32);
        expect(Math.max(...pixel(70, 50))).toBeLessThan(32);
        expect(pixel(5, 5)[0]).toBeGreaterThan(200);
    });
});
