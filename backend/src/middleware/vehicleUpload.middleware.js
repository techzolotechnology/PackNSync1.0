import multer from 'multer';
import path from 'path';
import fs from 'fs';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const VEHICLE_UPLOAD_DIR = path.join(__dirname, '../../uploads/vehicles');

if (!fs.existsSync(VEHICLE_UPLOAD_DIR)) {
    fs.mkdirSync(VEHICLE_UPLOAD_DIR, { recursive: true });
}

export const vehicleImageUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
        if (allowed.includes(file.mimetype)) return cb(null, true);
        cb(Object.assign(new Error('Upload JPG, PNG, or WEBP only.'), { statusCode: 400 }));
    },
});

/** Decode and re-encode public avatar/vehicle uploads before they reach disk or a CDN. */
export async function sanitizeVehicleUpload(req, _res, next) {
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
        const filename = `${randomUUID()}.jpg`;
        filePath = path.join(VEHICLE_UPLOAD_DIR, filename);
        await fs.promises.writeFile(filePath, normalized, { flag: 'wx', mode: 0o644 });
        req.file = { ...req.file, buffer: normalized, destination: VEHICLE_UPLOAD_DIR, filename, path: filePath, size: normalized.length, mimetype: 'image/jpeg' };
        return next();
    } catch {
        if (filePath) await fs.promises.unlink(filePath).catch(() => {});
        const error = Object.assign(new Error('Upload a valid JPG, PNG, or WEBP image.'), { statusCode: 400 });
        return next(error);
    } finally {
        sourceBuffer.fill(0);
        normalized?.fill(0);
    }
}
