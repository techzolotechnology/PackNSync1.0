import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import sharp from 'sharp';

export const VERIFICATION_UPLOAD_DIR = path.join(tmpdir(), 'pickandsync-verification');
fs.mkdirSync(VERIFICATION_UPLOAD_DIR, { recursive: true, mode: 0o700 });

const MIME_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

export const verificationUpload = multer({
    storage: multer.diskStorage({
        destination: (_req, _file, done) => done(null, VERIFICATION_UPLOAD_DIR),
        filename: (_req, _file, done) => done(null, `${Date.now()}_${randomBytes(16).toString('hex')}.jpg`),
    }),
    limits: { fileSize: 6 * 1024 * 1024 },
    fileFilter: (_req, file, done) => {
        if (MIME_EXT[file.mimetype]) return done(null, true);
        done(Object.assign(new Error('Upload a JPG, PNG, or WEBP document image.'), { statusCode: 400 }));
    },
});

export function validateAadhaarRedactionMasks(value) {
    let masks = value;
    if (typeof masks === 'string') {
        try { masks = JSON.parse(masks); }
        catch { throw Object.assign(new Error('Add masks over the Aadhaar number and QR code.'), { statusCode: 400 }); }
    }
    if (!Array.isArray(masks) || masks.length < 2 || masks.length > 8) {
        throw Object.assign(new Error('Add masks over the Aadhaar number and QR code.'), { statusCode: 400 });
    }
    const normalized = masks.map((mask) => {
        const { x, y, width, height } = mask || {};
        if (![x, y, width, height].every(Number.isFinite)
            || x < 0 || y < 0 || width < 0.025 || height < 0.015
            || x + width > 1 || y + height > 1) {
            throw Object.assign(new Error('The Aadhaar redaction masks are invalid. Adjust them and try again.'), { statusCode: 400 });
        }
        return { x, y, width, height };
    });
    return normalized;
}

export async function sanitizeVerificationUpload(filePath, redactionMasks = null) {
    const temporaryPath = `${filePath}.sanitized`;
    try {
        const source = sharp(filePath, { failOn: 'error', limitInputPixels: 40000000 }).rotate();
        if (redactionMasks) {
            const { data: normalized, info } = await source.toBuffer({ resolveWithObject: true });
            const shapes = redactionMasks.map(({ x, y, width, height }) => {
                const left = Math.round(x * info.width);
                const top = Math.round(y * info.height);
                const right = Math.min(info.width, Math.round((x + width) * info.width));
                const bottom = Math.min(info.height, Math.round((y + height) * info.height));
                return `<rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" fill="#000"/>`;
            }).join('');
            const overlay = Buffer.from(`<svg width="${info.width}" height="${info.height}" xmlns="http://www.w3.org/2000/svg">${shapes}</svg>`);
            await sharp(normalized).composite([{ input: overlay }]).jpeg({ quality: 88 }).toFile(temporaryPath);
        } else {
            await source.jpeg({ quality: 88 }).toFile(temporaryPath);
        }
        fs.renameSync(temporaryPath, filePath);
    } catch {
        if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        throw Object.assign(new Error('The uploaded file is not a valid document image.'), { statusCode: 400 });
    }
}

export function removeVerificationUpload(url) {
    const value = String(url || '');
    const filename = value.startsWith('/api/admin/verification-files/')
        ? value.slice('/api/admin/verification-files/'.length)
        : value;
    if (!/^\d+_[a-f0-9]{32}\.jpg$/.test(filename)) return false;
    const target = path.join(VERIFICATION_UPLOAD_DIR, filename);
    if (fs.existsSync(target)) fs.unlinkSync(target);
    return !fs.existsSync(target);
}
