import { afterEach, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { VERIFICATION_UPLOAD_DIR, verificationUpload, removeVerificationUpload, sanitizeVerificationUpload } from './verificationUpload.middleware.js';

const uploaded = new Set();

afterEach(() => {
    for (const filename of uploaded) removeVerificationUpload(filename);
    uploaded.clear();
});

function uploadApp() {
    const app = express();
    app.post(
        '/',
        verificationUpload.fields([
            { name: 'front', maxCount: 1 },
            { name: 'back', maxCount: 1 },
            { name: 'vehiclePhotos', maxCount: 8 },
        ]),
        (req, res) => res.json({ filename: req.files.front?.[0]?.filename }),
    );
    app.use((error, _req, res, next) => {
        if (!error) return next();
        return res.status(error.statusCode || 400).json({ error: error.message });
    });
    return app;
}

describe('verification document upload middleware', () => {
    it('uses a server-generated filename instead of a client path', async () => {
        const response = await request(uploadApp())
            .post('/')
            .attach('front', Buffer.from('synthetic upload'), { filename: '../../unsafe.html', contentType: 'image/jpeg' })
            .expect(200);

        expect(response.body.filename).toMatch(/^\d+_[a-f0-9]{32}\.jpg$/);
        uploaded.add(response.body.filename);
        expect(fs.existsSync(path.join(VERIFICATION_UPLOAD_DIR, response.body.filename))).toBe(true);
    });

    it('rejects unsupported MIME types and undeclared multipart fields', async () => {
        await request(uploadApp())
            .post('/')
            .attach('front', Buffer.from('synthetic'), { filename: 'document.pdf', contentType: 'application/pdf' })
            .expect(400);

        await request(uploadApp())
            .post('/')
            .attach('unexpected', Buffer.from('synthetic'), { filename: 'extra.jpg', contentType: 'image/jpeg' })
            .expect(400);
    });

    it('rejects a file that claims to be an image but contains invalid image bytes', async () => {
        const filename = `${Date.now()}_${'a'.repeat(32)}.jpg`;
        const filePath = path.join(VERIFICATION_UPLOAD_DIR, filename);
        fs.writeFileSync(filePath, '<script>alert(1)</script>');

        await expect(sanitizeVerificationUpload(filePath)).rejects.toMatchObject({ statusCode: 400 });
        expect(fs.existsSync(filePath)).toBe(false);
    });
});
