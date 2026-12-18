import { removeVerificationUpload } from '../middleware/verificationUpload.middleware.js';
import { cloudinary, isCloudinaryConfigured } from './cloudinary.js';

export async function deletePrivateVerificationDocument(record) {
    const reference = String(record?.digiLockerId || '');
    if (reference.startsWith('cloudinary://')) {
        if (!isCloudinaryConfigured()) return false;
        try {
            const result = await cloudinary.uploader.destroy(reference.slice('cloudinary://'.length), {
                resource_type: 'image', type: 'authenticated',
            });
            return result.result === 'ok' || result.result === 'not found';
        } catch (error) {
            console.error('[KYC] Private document deletion failed:', error.name);
            return false;
        }
    }
    if (!record?.documentUrl && !reference) return true;
    return removeVerificationUpload(record.documentUrl);
}
