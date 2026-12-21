import { prisma } from './prisma.js';
import { notifyUser } from './notify.js';
import { deletePrivateStorageReference, deletePrivateVerificationDocument } from './privateVerificationDocuments.js';

export const VERIFICATION_PENDING_RETENTION_DAYS = 30;
export const VERIFICATION_EXPIRY_REASON = 'This submission expired because it was not reviewed within 30 days. Please upload it again.';

export function verificationCutoff(now = new Date()) {
    return new Date(now.getTime() - VERIFICATION_PENDING_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

/** Remove pending identity evidence after 30 days and retry storage deletion failures. */
export async function expirePendingVerificationDocuments(now = new Date(), batchSize = 50) {
    const cutoff = verificationCutoff(now);
    const expired = await prisma.verification.findMany({
        where: { status: 'PENDING', createdAt: { lte: cutoff } },
        orderBy: { createdAt: 'asc' }, take: batchSize,
        select: { id: true, userId: true, documentType: true, documentNumber: true, documentUrl: true, digiLockerId: true },
    });

    let markedExpired = 0;
    for (const record of expired) {
        const changed = await prisma.verification.updateMany({
            where: { id: record.id, status: 'PENDING' },
            data: { status: 'EXPIRED', rejectionReason: VERIFICATION_EXPIRY_REASON, verifiedAt: null },
        });
        if (changed.count !== 1) continue;
        markedExpired += 1;
        if (record.documentType === 'RC' && record.documentNumber) {
            const vehicles = await prisma.vehicle.findMany({
                where: { ownerId: record.userId, licensePlate: record.documentNumber },
                select: { id: true },
            });
            const ids = vehicles.map(({ id }) => id);
            if (ids.length) {
                await prisma.vehicle.updateMany({ where: { id: { in: ids } }, data: { isVerified: false, rcUrl: null } });
                await prisma.rentalListing.updateMany({ where: { vehicleId: { in: ids } }, data: { isActive: false } });
            }
        }
        try {
            await notifyUser({
                userId: record.userId, type: 'REQUEST_REJECTED', title: 'Document review expired',
                body: 'Your submission expired after 30 days without a review. Please submit it again.',
                data: { verificationId: record.id, documentType: record.documentType },
            });
        } catch (error) {
            console.warn('[KYC] Expiry notice failed:', error.name);
        }
    }

    const cleanup = await prisma.verification.findMany({
        where: { status: { in: ['EXPIRED', 'VERIFIED', 'REJECTED', 'WITHDRAWN'] }, OR: [{ digiLockerId: { not: null } }, { documentUrl: { not: null } }] },
        orderBy: { createdAt: 'asc' },
        select: { id: true, status: true, documentUrl: true, digiLockerId: true },
    });
    let verificationDeleted = 0;
    for (const record of cleanup) {
        if (!(await deletePrivateVerificationDocument(record))) continue;
        const result = await prisma.verification.updateMany({
            where: { id: record.id, status: record.status },
            data: { documentUrl: null, digiLockerId: null },
        });
        if (result.count) verificationDeleted += 1;
    }

    const staleUploadCutoff = new Date(now.getTime() - 60 * 60 * 1000);
    const orphanedUploads = await prisma.privateDocumentCleanup.findMany({
        where: { OR: [
            { storageProvider: 'CLOUDINARY_CLEANUP' },
            { storageProvider: 'CLOUDINARY_UPLOADING', createdAt: { lte: staleUploadCutoff } },
        ] },
        orderBy: { createdAt: 'asc' }, take: batchSize,
        select: { id: true, storageProvider: true, storageReference: true },
    });
    let orphanedDeleted = 0;
    for (const upload of orphanedUploads) {
        if (!await deletePrivateStorageReference(upload.storageProvider, upload.storageReference)) continue;
        const result = await prisma.privateDocumentCleanup.deleteMany({ where: { id: upload.id } });
        if (result.count) orphanedDeleted += 1;
    }
    return {
        markedExpired, deleted: verificationDeleted + orphanedDeleted,
        pendingDeletion: cleanup.length - verificationDeleted + orphanedUploads.length - orphanedDeleted,
    };
}
