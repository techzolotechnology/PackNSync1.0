import { it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import sharp from 'sharp';
import { unlink, access } from 'node:fs/promises';
import path from 'node:path';
import { rcUpload } from './rcUpload.middleware.js';
import { VERIFICATION_UPLOAD_DIR, sanitizeVerificationUpload } from './verificationUpload.middleware.js';

it('keeps concurrent RC uploads private, strips metadata and cleans corrupt files', async () => {
    const app = express();
    const files = [];
    app.post('/', (req, res, next) => {
        req.user = { id: 'synthetic-host' };
        next();
    }, rcUpload.single('rcImage'), async (req, res) => {
        files.push(req.file.path);
        try {
            await sanitizeVerificationUpload(req.file.path);
            const { format, exif } = await sharp(req.file.path).metadata();
            res.json({ format, hasExif: Boolean(exif) });
        } catch (error) {
            res.sendStatus(error.statusCode || 500);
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
        expect(new Set(files).size).toBe(3);
        for (const file of files) {
            expect(path.dirname(file)).toBe(VERIFICATION_UPLOAD_DIR);
            expect(path.basename(file)).toMatch(/^[a-f0-9-]{36}\.jpg$/);
        }
        await expect(access(files[2])).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
        await Promise.all(files.map(file => unlink(file).catch(error => {
            if (error.code !== 'ENOENT') throw error;
        })));
    }
});
