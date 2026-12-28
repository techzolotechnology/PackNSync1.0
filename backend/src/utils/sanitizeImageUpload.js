import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { AppError } from './AppError.js';

const formats = {
    'image/jpeg':'jpeg', 'image/jpg':'jpeg', 'image/png':'png', 'image/webp':'webp',
};

/** Decode and re-encode an uploaded photo, removing metadata and bounding decoded pixels. */
export async function sanitizeImageUpload(file, { maxPixels = 24_000_000, maxDimension = 4096 } = {}) {
    if (!file?.path) throw new AppError('An image file is required.', 400);
    const expected = formats[file.mimetype];
    const temporary = file.path + '.' + randomUUID() + '.sanitized';
    try {
        if (!expected) throw new Error('Unsupported image type');
        const image = sharp(file.path, { failOn: 'error', limitInputPixels: maxPixels });
        const meta = await image.metadata();
        if (meta.format !== expected || !meta.width || !meta.height || meta.width * meta.height > maxPixels || (meta.pages || 1) !== 1) {
            throw new Error('Invalid image content');
        }
        const output=image.rotate().resize({ width:maxDimension, height:maxDimension, fit:'inside', withoutEnlargement:true });
        if (expected==='jpeg') output.jpeg({quality:90});
        else if (expected==='png') output.png({compressionLevel:8});
        else output.webp({quality:90});
        await output.toFile(temporary);
        await fs.rename(temporary,file.path);
        return file;
    } catch {
        await Promise.allSettled([fs.unlink(temporary),fs.unlink(file.path)]);
        throw new AppError('The uploaded image is invalid, too large or does not match its file type.',400);
    }
}
export async function removeTemporaryUpload(file) {
    if (file?.path) await fs.unlink(file.path).catch(()=>{});
}
