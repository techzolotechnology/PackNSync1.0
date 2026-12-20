import { afterEach, describe, expect, it, vi } from 'vitest';
import { unlink } from 'node:fs/promises';
import sharp from 'sharp';
import { sanitizeAircraftDocument } from './aircraftUpload.middleware.js';

let savedFile;
afterEach(async () => {
    if (savedFile) await unlink(savedFile).catch(() => {});
    savedFile = undefined;
});

describe('aircraft document upload sanitization', () => {
    it('normalizes decoded documents to a private JPEG and clears the source buffer', async () => {
        const sourceBuffer = await sharp({
            create: { width: 10, height: 10, channels: 3, background: '#92816f' },
        }).png().toBuffer();
        const req = {
            user: { id: 'synthetic-host' },
            file: { fieldname: 'rcImage', originalname: 'permit.png', mimetype: 'image/png', buffer: sourceBuffer },
        };
        const next = vi.fn();

        await sanitizeAircraftDocument(req, {}, next);

        expect(next).toHaveBeenCalledWith();
        expect(req.file.filename).toMatch(/^aircraft_[a-f0-9-]{36}\.jpg$/);
        expect(req.file.mimetype).toBe('image/jpeg');
        expect(req.file).not.toHaveProperty('buffer');
        expect(sourceBuffer.every((byte) => byte === 0)).toBe(true);
        savedFile = req.file.path;
        const metadata = await sharp(savedFile).metadata();
        expect(metadata.format).toBe('jpeg');
        expect(metadata.exif).toBeUndefined();
    });

    it('rejects spoofed non-image content even when the MIME claims PNG', async () => {
        const sourceBuffer = Buffer.from('<!doctype html><script>alert(1)</script>');
        const req = {
            user: { id: 'synthetic-host' },
            file: { fieldname: 'rcImage', originalname: 'permit.png', mimetype: 'image/png', buffer: sourceBuffer },
        };
        const next = vi.fn();

        await sanitizeAircraftDocument(req, {}, next);

        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
        expect(sourceBuffer.every((byte) => byte === 0)).toBe(true);
    });
});
