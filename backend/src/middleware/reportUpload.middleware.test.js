import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFile, unlink } from 'node:fs/promises';
import sharp from 'sharp';
import { sanitizeReportEvidence } from './reportUpload.middleware.js';

let savedFile;
afterEach(async () => {
    if (savedFile) await unlink(savedFile).catch(() => {});
    savedFile = undefined;
});

describe('private report evidence upload sanitization', () => {
    it('re-encodes decoded image bytes to a metadata-free JPEG and clears the in-memory source', async () => {
        const sourceBuffer = await sharp({
            create: { width: 12, height: 8, channels: 3, background: '#7294b8' },
        }).png().toBuffer();
        const req = {
            user: { id: 'synthetic-owner' },
            file: { fieldname: 'image', originalname: 'photo.png', mimetype: 'image/png', buffer: sourceBuffer },
        };
        const next = vi.fn();

        await sanitizeReportEvidence(req, {}, next);

        expect(next).toHaveBeenCalledWith();
        expect(req.file.filename).toMatch(/^synthetic-owner_\d+_[a-f0-9]{8}\.jpg$/);
        expect(req.file.mimetype).toBe('image/jpeg');
        expect(req.file).not.toHaveProperty('buffer');
        expect(sourceBuffer.every((byte) => byte === 0)).toBe(true);
        savedFile = req.file.path;
        const output = await readFile(savedFile);
        const metadata = await sharp(output).metadata();
        expect(metadata.format).toBe('jpeg');
        expect(metadata.exif).toBeUndefined();
    });

    it('rejects content that claims to be an image but cannot be decoded', async () => {
        const sourceBuffer = Buffer.from('<script>alert(1)</script>');
        const req = {
            user: { id: 'synthetic-owner' },
            file: { fieldname: 'image', originalname: 'spoof.jpg', mimetype: 'image/jpeg', buffer: sourceBuffer },
        };
        const next = vi.fn();

        await sanitizeReportEvidence(req, {}, next);

        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
        expect(sourceBuffer.every((byte) => byte === 0)).toBe(true);
    });
});
