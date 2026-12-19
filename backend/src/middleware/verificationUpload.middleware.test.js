import { afterEach, describe, expect, it, vi } from 'vitest';
const { recognize, createWorker } = vi.hoisted(() => {
    const recognize = vi.fn().mockResolvedValue({ data: { text: '' } });
    return { recognize, createWorker: vi.fn().mockResolvedValue({ recognize, terminate: vi.fn() }) };
});
vi.mock('tesseract.js', () => ({ createWorker }));
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createWorker as mockedCreateWorker } from 'tesseract.js';
import { BarcodeFormat, MultiFormatWriter } from '@zxing/library';
import { hasVisibleAadhaarNumber, hasVisibleQrCode, sanitizeVerificationUpload, validateAadhaarRedactionMasks } from './verificationUpload.middleware.js';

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

    it('detects a visible 12-digit number without retaining OCR text', () => {
        expect(hasVisibleAadhaarNumber('ID: 1234 5678 9012')).toBe(true);
        expect(hasVisibleAadhaarNumber('ID: 1234 5678 XXXX')).toBe(false);
    });

    it('detects QR codes in a greyscale image', () => {
        const matrix = new MultiFormatWriter().encode('synthetic-uid-payload', BarcodeFormat.QR_CODE, 128, 128, new Map());
        const pixels = new Uint8ClampedArray(matrix.getWidth() * matrix.getHeight());
        for (let y = 0; y < matrix.getHeight(); y += 1) {
            for (let x = 0; x < matrix.getWidth(); x += 1) pixels[y * matrix.getWidth() + x] = matrix.get(x, y) ? 0 : 255;
        }
        expect(hasVisibleQrCode(pixels, matrix.getWidth(), matrix.getHeight())).toBe(true);
        expect(hasVisibleQrCode(new Uint8ClampedArray(128 * 128).fill(255), 128, 128)).toBe(false);
    });

    it('rejects an Aadhaar image when OCR still sees a 12-digit number', async () => {
        const file = path.join(os.tmpdir(), `kyc-visible-number-${Date.now()}.png`);
        temporaryFiles.add(file);
        await sharp({ create: { width: 100, height: 100, channels: 3, background: '#ffffff' } }).png().toFile(file);
        recognize.mockResolvedValueOnce({ data: { text: '1234 5678 9012' } });

        await expect(sanitizeVerificationUpload(file, validMasks)).rejects.toThrow(/12-digit number is still visible/);
        expect(fs.existsSync(file)).toBe(false);
    });

    it('rejects an Aadhaar image when a QR code remains outside the masks', async () => {
        const file = path.join(os.tmpdir(), `kyc-visible-qr-${Date.now()}.png`);
        temporaryFiles.add(file);
        const matrix = new MultiFormatWriter().encode('synthetic-uid-payload', BarcodeFormat.QR_CODE, 128, 128, new Map());
        const pixels = new Uint8Array(matrix.getWidth() * matrix.getHeight());
        for (let y = 0; y < matrix.getHeight(); y += 1) {
            for (let x = 0; x < matrix.getWidth(); x += 1) pixels[y * matrix.getWidth() + x] = matrix.get(x, y) ? 0 : 255;
        }
        const qrCode = await sharp(pixels, { raw: { width: matrix.getWidth(), height: matrix.getHeight(), channels: 1 } }).png().toBuffer();
        const qr = await sharp({ create: { width: 160, height: 160, channels: 3, background: '#ffffff' } })
            .composite([{ input: qrCode, left: 16, top: 16 }]).png().toBuffer();
        await sharp({ create: { width: 400, height: 400, channels: 3, background: '#ffffff' } })
            .composite([{ input: qr, left: 20, top: 20 }]).png().toFile(file);
        await expect(sanitizeVerificationUpload(file, [
            { x: 0.75, y: 0.75, width: 0.12, height: 0.08 },
            { x: 0.78, y: 0.2, width: 0.1, height: 0.08 },
        ])).rejects.toThrow(/QR code is still visible/);
        expect(fs.existsSync(file)).toBe(false);
    });

    it('accepts an Aadhaar image after the masks hide its synthetic QR code', async () => {
        const file = path.join(os.tmpdir(), `kyc-masked-qr-${Date.now()}.png`);
        temporaryFiles.add(file);
        const matrix = new MultiFormatWriter().encode('synthetic-uid-payload', BarcodeFormat.QR_CODE, 128, 128, new Map());
        const pixels = new Uint8Array(matrix.getWidth() * matrix.getHeight());
        for (let y = 0; y < matrix.getHeight(); y += 1) {
            for (let x = 0; x < matrix.getWidth(); x += 1) pixels[y * matrix.getWidth() + x] = matrix.get(x, y) ? 0 : 255;
        }
        const qrCode = await sharp(pixels, { raw: { width: matrix.getWidth(), height: matrix.getHeight(), channels: 1 } }).png().toBuffer();
        const qr = await sharp({ create: { width: 160, height: 160, channels: 3, background: '#ffffff' } })
            .composite([{ input: qrCode, left: 16, top: 16 }]).png().toBuffer();
        await sharp({ create: { width: 400, height: 400, channels: 3, background: '#ffffff' } })
            .composite([{ input: qr, left: 20, top: 20 }]).png().toFile(file);

        await expect(sanitizeVerificationUpload(file, [
            { x: 0.02, y: 0.02, width: 0.42, height: 0.42 },
            { x: 0.72, y: 0.72, width: 0.12, height: 0.08 },
        ])).resolves.toBeUndefined();
        expect((await sharp(file).metadata()).format).toBe('jpeg');
        const [ocrImage] = recognize.mock.calls.at(-1);
        const ocrMetadata = await sharp(ocrImage).metadata();
        expect(ocrMetadata.width).toBeLessThanOrEqual(2200);
        expect(ocrMetadata.height).toBeLessThanOrEqual(2200);
        expect(mockedCreateWorker).toHaveBeenCalledTimes(1);
    });
});
