import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { randomBytes } from 'crypto';
import { fileURLToPath } from 'url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
/** Private: never served by express.static (see index.js). */
export const REPORT_UPLOAD_DIR = path.join(__dirname, '../../uploads/reports');

if (!fs.existsSync(REPORT_UPLOAD_DIR)) {
    fs.mkdirSync(REPORT_UPLOAD_DIR, { recursive: true });
}

const MIME_EXT = { 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

export const reportEvidenceUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 6 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        if (MIME_EXT[file.mimetype]) return cb(null, true);
        cb(Object.assign(new Error('Upload photos as JPG, PNG, or WEBP.'), { statusCode: 400 }));
    },
});

/** Decode and re-encode private report evidence before persisting it. */
export async function sanitizeReportEvidence(req, _res, next) {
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
        const filename = `${req.user.id}_${Date.now()}_${randomBytes(4).toString('hex')}.jpg`;
        filePath = path.join(REPORT_UPLOAD_DIR, filename);
        await fs.promises.writeFile(filePath, normalized, { flag: 'wx', mode: 0o600 });
        const { buffer: _buffer, ...metadata } = req.file;
        req.file = { ...metadata, destination: REPORT_UPLOAD_DIR, filename, path: filePath, size: normalized.length, mimetype: 'image/jpeg' };
        return next();
    } catch {
        if (filePath) await fs.promises.unlink(filePath).catch(() => {});
        return next(Object.assign(new Error('Upload a valid JPG, PNG, or WEBP image.'), { statusCode: 400 }));
    } finally {
        sourceBuffer.fill(0);
        normalized?.fill(0);
    }
}
