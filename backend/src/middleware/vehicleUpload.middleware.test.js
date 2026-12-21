import { afterEach, expect, it } from 'vitest';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { sanitizeVehicleUpload, VEHICLE_UPLOAD_DIR, vehicleImageUpload } from './vehicleUpload.middleware.js';

const writtenFiles = new Set();
function uploadApp() {
    const app = express();
    app.post('/upload', (req, _res, next) => { req.user = { id: 'synthetic-user' }; next(); },
        vehicleImageUpload.single('image'), sanitizeVehicleUpload, async (req, res) => {
            writtenFiles.add(req.file.path);
            const metadata = await sharp(req.file.path).metadata();
            res.json({ filename: req.file.filename, mimeType: req.file.mimetype, format: metadata.format, hasExif: Boolean(metadata.exif) });
        });
    app.use((error, _req, res, _next) => res.status(error.statusCode || error.status || 500).json({ message: error.message }));
    return app;
}

afterEach(async () => {
    await Promise.all([...writtenFiles].map((file) => fs.unlink(file).catch(() => {})));
    writtenFiles.clear();
});

it('rejects content that lies about its image MIME type without writing a file', async () => {
    const app = uploadApp();
    const before = new Set(await fs.readdir(VEHICLE_UPLOAD_DIR));
    const response = await request(app).post('/upload')
        .attach('image', Buffer.from('<html><script>alert(1)</script></html>'), { filename: 'photo.png', contentType: 'image/png' });
    expect(response.status).toBe(400);
    expect(new Set(await fs.readdir(VEHICLE_UPLOAD_DIR))).toEqual(before);
});

it('rewrites valid vehicle images to private-name, metadata-free JPEGs', async () => {
    const app = uploadApp();
    const image = await sharp({ create: { width: 64, height: 48, channels: 3, background: 'navy' } })
        .png().withMetadata({ orientation: 6 }).toBuffer();
    const response = await request(app).post('/upload')
        .attach('image', image, { filename: 'user-controlled-name.png', contentType: 'image/png' })
        .expect(200);
    expect(response.body).toMatchObject({ mimeType: 'image/jpeg', format: 'jpeg', hasExif: false });
    expect(response.body.filename).toMatch(/^[a-f0-9-]{36}\.jpg$/);
    expect(response.body.filename).not.toContain('user-controlled-name');
});
