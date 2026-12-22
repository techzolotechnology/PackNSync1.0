import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { AppError } from './AppError.js';
import { cloudinary, isCloudinaryConfigured } from './cloudinary.js';
import { VERIFICATION_UPLOAD_DIR } from '../middleware/verificationUpload.middleware.js';
import { RC_UPLOAD_DIR } from '../middleware/rcUpload.middleware.js';

const LOCAL_PREFIX = 'local-verification:';
const LOCAL_RC_PREFIX = 'local-rc:';

export function legacyVerificationStorageKey(value) {
    const prefix = '/api/admin/verification-files/';
    if (typeof value !== 'string' || !value.startsWith(prefix)) return null;
    const filename = value.slice(prefix.length);
    return /^\d+_[a-f0-9]{32}\.jpg$/.test(filename) ? `${LOCAL_PREFIX}${filename}` : null;
}

export function legacyRcStorageKey(value) {
    const prefix = '/api/admin/rc-files/';
    if (typeof value !== 'string' || !value.startsWith(prefix)) return null;
    const filename = value.slice(prefix.length);
    return /^[0-9a-f-]{36}_[A-Z0-9]+_\d+\.(?:jpg|png|webp)$/i.test(filename) ? `${LOCAL_RC_PREFIX}${filename}` : null;
}

export async function storeVerificationAsset(file) {
    if (!file?.path || !file?.filename) throw new AppError('Document image is missing.', 400);

    if (!isCloudinaryConfigured()) {
        if (process.env.NODE_ENV === 'production') {
            throw new AppError('Private document storage is unavailable. Please try again later.', 503);
        }
        const asset = {
            storageKey: `${LOCAL_PREFIX}${file.filename}`,
            mimeType: 'image/jpeg',
            byteSize: fs.statSync(file.path).size,
        };
        return asset;
    }

    const publicId = `pickandsync/verification/${randomUUID()}`;
    try {
        const uploaded = await cloudinary.uploader.upload(file.path, {
            public_id: publicId,
            resource_type: 'image',
            type: 'authenticated',
            overwrite: false,
            unique_filename: false,
            use_filename: false,
        });
        return {
            storageKey: uploaded.public_id,
            mimeType: 'image/jpeg',
            byteSize: Number(uploaded.bytes) || fs.statSync(file.path).size,
        };
    } finally {
        fs.rmSync(file.path, { force: true });
    }
}

export function isLocalVerificationAsset(storageKey) {
    return typeof storageKey === 'string' && storageKey.startsWith(LOCAL_PREFIX);
}

export async function deleteVerificationAsset(storageKey) {
    if (!storageKey) return;
    if (storageKey.startsWith(LOCAL_PREFIX)) {
        const filename = storageKey.slice(LOCAL_PREFIX.length);
        if (!/^\d+_[a-f0-9]{32}\.jpg$/.test(filename)) throw new Error('Private verification file could not be identified.');
        fs.rmSync(`${VERIFICATION_UPLOAD_DIR}/${filename}`, { force: true });
        return;
    }
    if (storageKey.startsWith(LOCAL_RC_PREFIX)) {
        const filename = storageKey.slice(LOCAL_RC_PREFIX.length);
        if (!/^[0-9a-f-]{36}_[A-Z0-9]+_\d+\.(?:jpg|png|webp)$/i.test(filename)) throw new Error('Private verification file could not be identified.');
        fs.rmSync(`${RC_UPLOAD_DIR}/${filename}`, { force: true });
        return;
    }
    if (!/^pickandsync\/verification\/[0-9a-f-]{36}$/i.test(storageKey)) throw new Error('Private verification file could not be identified.');
    if (!isCloudinaryConfigured()) throw new Error('Private document storage is unavailable.');
    const result = await cloudinary.uploader.destroy(storageKey, {
        resource_type: 'image',
        type: 'authenticated',
        invalidate: true,
    });
    if (!['ok', 'not found'].includes(result?.result)) {
        throw new Error('Private document removal was not confirmed.');
    }
}

export function verificationAssetDownloadUrl(storageKey) {
    if (!storageKey || storageKey.startsWith(LOCAL_PREFIX) || !/^pickandsync\/verification\/[0-9a-f-]{36}$/i.test(storageKey)) return null;
    if (!isCloudinaryConfigured()) return null;
    return cloudinary.utils.private_download_url(storageKey, 'jpg', {
        type: 'authenticated',
        expires_at: Math.floor(Date.now() / 1000) + 60,
    });
}
