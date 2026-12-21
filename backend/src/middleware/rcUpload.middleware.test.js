import { it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import sharp from 'sharp';
import { rcUpload } from './rcUpload.middleware.js';
import { sanitizeVerificationUpload } from './verificationUpload.middleware.js';

it('keeps concurrent RC uploads private, strips metadata and cleans corrupt files', async () => {
    const app = express();
    const received = [];
    app.post('/', (req, res, next) => {
        req.user = { id: 'synthetic-host' };
        next();
    }, rcUpload.single('rcImage'), async (req, res) => {
        received.push(req.file.buffer);
        try {
            const sanitized = await sanitizeVerificationUpload(req.file.buffer);
            const { format, exif } = await sharp(sanitized).metadata();
            res.json({ format, hasExif: Boolean(exif) });
        } catch (error) {
            res.sendStatus(error.statusCode || 500);
        } finally {
            req.file.buffer.fill(0);
        }
    });
    const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: 'blue' } })
        .jpeg().withMetadata().toBuffer();
    const upload = bytes => request(app).post('/').field('licensePlate', 'TESTPLATE')
        .attach('rcImage', bytes, 'TESTPLATE.jpg');
    try {
        const responses = await Promise.all([upload(image), upload(image)]);
        for (const response of responses) expect(response.body).toEqual({ format: 'jpeg', hasExif: false });
        await upload(Buffer.from('invalid')).expect(400);
        expect(received).toHaveLength(3);
        expect(received.every((buffer) => Buffer.isBuffer(buffer) && buffer.every((byte) => byte === 0))).toBe(true);
    } finally {
        received.forEach((buffer) => buffer.fill(0));
    }
});
