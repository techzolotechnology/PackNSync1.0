import multer from 'multer';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import sharp from 'sharp';
import { RC_UPLOAD_DIR } from './rcUpload.middleware.js';

const supportedTypes = ['image/jpeg', 'image/png', 'image/webp'];
export const aircraftUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024 },
    fileFilter: (_req, file, done) => supportedTypes.includes(file.mimetype)
        ? done(null, true)
        : done(Object.assign(new Error('Upload JPG, PNG or WEBP documents, up to 8 MB.'), { statusCode: 400 })),
});

/** Decode and normalize private aircraft documents before writing them to disk. */
export async function sanitizeAircraftDocument(req, _res, next) {
    if (!req.file) return next();
    const sourceBuffer = req.file.buffer;
    let normalized;
    let filePath;
    try {
        normalized = await sharp(sourceBuffer, { failOn: 'error', limitInputPixels: 40000000 })
            .rotate()
            .resize({ width: 3000, height: 3000, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: 88 })
            .toBuffer();
        const filename = `aircraft_${randomUUID()}.jpg`;
        filePath = path.join(RC_UPLOAD_DIR, filename);
        await fs.promises.writeFile(filePath, normalized, { flag: 'wx', mode: 0o600 });
        const { buffer: _buffer, ...metadata } = req.file;
        req.file = { ...metadata, destination: RC_UPLOAD_DIR, filename, path: filePath, size: normalized.length, mimetype: 'image/jpeg' };
        return next();
    } catch {
        if (filePath) await fs.promises.unlink(filePath).catch(() => {});
        return next(Object.assign(new Error('Upload a valid JPG, PNG, or WEBP document image.'), { statusCode: 400 }));
    } finally {
        sourceBuffer.fill(0);
        normalized?.fill(0);
    }
}
