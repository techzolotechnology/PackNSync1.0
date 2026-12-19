import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import ZXing from '@zxing/library';

const {
    BinaryBitmap, ChecksumException, FormatException,
    HybridBinarizer, NotFoundException, QRCodeReader, RGBLuminanceSource,
} = ZXing;

const require = createRequire(import.meta.url);
const aadhaarOcrLanguagePath = path.join(path.dirname(require.resolve('@tesseract.js-data/eng')), '4.0.0_best_int');
const aadhaarOcrCachePath = path.join(tmpdir(), 'pickandsync-aadhaar-ocr');
fs.mkdirSync(aadhaarOcrCachePath, { recursive: true, mode: 0o700 });
let aadhaarOcrWorkerPromise;
let aadhaarOcrQueue = Promise.resolve();

function getAadhaarOcrWorker() {
    if (!aadhaarOcrWorkerPromise) {
        aadhaarOcrWorkerPromise = createWorker('eng', 1, {
            langPath: aadhaarOcrLanguagePath,
            cachePath: aadhaarOcrCachePath,
            gzip: true,
            logger: () => {},
        }).then((worker) => {
            // Reuse OCR across uploads without letting its idle thread keep a CLI/test process alive.
            worker.worker?.unref?.();
            return worker;
        }).catch((error) => {
            aadhaarOcrWorkerPromise = null;
            throw error;
        });
    }
    return aadhaarOcrWorkerPromise;
}

function recognizeAadhaarText(image) {
    const task = aadhaarOcrQueue.then(async () => {
        const worker = await getAadhaarOcrWorker();
        worker.worker?.ref?.();
        try {
            return await worker.recognize(image);
        } finally {
            worker.worker?.unref?.();
        }
    });
    aadhaarOcrQueue = task.then(() => undefined, () => undefined);
    return task;
}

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

export function hasVisibleAadhaarNumber(text = '') {
    return /\b(?:\d[\s-]?){12}\b/.test(String(text));
}

export function hasVisibleQrCode(luminance, width, height) {
    const reader = new QRCodeReader();
    try {
        reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luminance, width, height))));
        return true;
    } catch (error) {
        if (error instanceof NotFoundException || error instanceof FormatException || error instanceof ChecksumException) return false;
        throw error;
    } finally {
        reader.reset();
    }
}

async function assertAadhaarSecretsMasked(filePath) {
    try {
        // Bound CPU and memory even for images near the upload pixel limit.
        const boundedImage = await sharp(filePath, { limitInputPixels: 40000000 })
            .resize({ width: 2200, height: 2200, fit: 'inside', withoutEnlargement: true })
            .greyscale().png({ compressionLevel: 6 }).toBuffer();
        const { data: luminance, info } = await sharp(boundedImage).greyscale()
            .raw().toBuffer({ resolveWithObject: true });
        if (hasVisibleQrCode(new Uint8ClampedArray(luminance), info.width, info.height)) {
            throw Object.assign(new Error('A QR code is still visible. Add a mask over it and submit again.'), { statusCode: 400 });
        }
        const { data } = await recognizeAadhaarText(boundedImage);
        if (hasVisibleAadhaarNumber(data?.text)) {
            throw Object.assign(new Error('A 12-digit number is still visible. Add a mask over it and submit again.'), { statusCode: 400 });
        }
    } catch (error) {
        if (error.statusCode) throw error;
        throw Object.assign(new Error('We could not safely check the Aadhaar masks. Please try again later.'), { statusCode: 503 });
    }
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
            await assertAadhaarSecretsMasked(temporaryPath);
        } else {
            await source.jpeg({ quality: 88 }).toFile(temporaryPath);
        }
        fs.renameSync(temporaryPath, filePath);
    } catch (error) {
        if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        if (error.statusCode) throw error;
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
