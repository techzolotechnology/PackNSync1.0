import { removeVerificationUpload } from '../middleware/verificationUpload.middleware.js';
import { cloudinary, isCloudinaryConfigured } from './cloudinary.js';

export async function deletePrivateStorageReference(provider, reference) {
    const value = String(reference || '');
    if (provider === 'CLOUDINARY' || value.startsWith('cloudinary://')) {
        if (!isCloudinaryConfigured()) return false;
        const publicId = value.replace(/^cloudinary:\/\//, '');
        try {
            const result = await cloudinary.uploader.destroy(publicId, {
                resource_type: 'image', type: 'authenticated',
            });
            return result.result === 'ok' || result.result === 'not found';
        } catch (error) {
            console.error('[KYC] Private document deletion failed:', error.name);
            return false;
        }
    }
    return false;
}

export async function deletePrivateVerificationDocument(record) {
    const reference = String(record?.digiLockerId || '');
    if (reference.startsWith('cloudinary://')) {
        return deletePrivateStorageReference('CLOUDINARY', reference);
    }
    if (!record?.documentUrl && !reference) return true;
    return removeVerificationUpload(record.documentUrl);
}
