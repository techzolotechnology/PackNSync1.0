import { randomUUID } from 'node:crypto';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { sanitizeVerificationUpload, validateAadhaarRedactionMasks } from '../middleware/verificationUpload.middleware.js';
import { assertRoadVehicle } from '../utils/vehicleCategories.js';
import { cloudinary, isCloudinaryConfigured } from '../utils/cloudinary.js';
import { POLICY_VERSIONS, getUserVerificationState } from '../utils/verificationHelpers.js';
import { notifyUser } from '../utils/notify.js';
import { deletePrivateVerificationDocument } from '../utils/privateVerificationDocuments.js';

const IDENTITY_TYPES = new Set(['AADHAAR_FRONT', 'AADHAAR_BACK', 'PAN_FRONT', 'PAN_BACK', 'DL_FRONT', 'DL_BACK']);

const publicSubmission = ({ id, documentType, status, rejectionReason, createdAt }) => ({
    id, documentType, status, rejectionReason, createdAt,
});

async function recordVerificationConsent(userId) {
    const policyType = 'VERIFICATION_DOCUMENT_REVIEW';
    const policyVersion = POLICY_VERSIONS[policyType];
    // The first document sides can arrive together. Record consent once before storage.
    await prisma.$transaction(async (db) => {
        await db.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
        const where = { userId, policyType, policyVersion };
        if (!await db.policyAcceptance.findFirst({ where })) {
            await db.policyAcceptance.create({ data: where });
        }
    });
}

async function storePrivateImage(imageBuffer, publicId) {
    if (!isCloudinaryConfigured()) throw new AppError('Secure document storage is temporarily unavailable. Please try again later.', 503);
    const uploaded = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({
            folder: 'packandsync/verification', public_id: publicId,
            resource_type: 'image', type: 'authenticated',
        }, (error, result) => error ? reject(error) : resolve(result));
        stream.end(imageBuffer);
    });
    return `cloudinary://${uploaded.public_id}`;
}

async function deletePrivateImage(reference) {
    const publicId = String(reference || '').replace(/^cloudinary:\/\//, '');
    if (!publicId || !isCloudinaryConfigured()) return false;
    try {
        const result = await cloudinary.uploader.destroy(publicId, { resource_type: 'image', type: 'authenticated' });
        return result.result === 'ok' || result.result === 'not found';
    } catch {
        return false;
    }
}

async function saveSubmission({ userId, documentType, fileBuffer, documentNumber = null, redactionMasks = null }) {
    let sanitizedBuffer;
    let privateRef;
    let cleanupId;
    try {
        sanitizedBuffer = await sanitizeVerificationUpload(fileBuffer, redactionMasks);
        if (!isCloudinaryConfigured()) throw new AppError('Secure document storage is temporarily unavailable. Please try again later.', 503);
        const publicId = randomUUID();
        privateRef = `cloudinary://packandsync/verification/${publicId}`;
        cleanupId = randomUUID();
        await prisma.privateDocumentCleanup.create({ data: {
            id: cleanupId, storageProvider: 'CLOUDINARY_UPLOADING', storageReference: privateRef,
        } });
        privateRef = await storePrivateImage(sanitizedBuffer, publicId);
        await prisma.privateDocumentCleanup.updateMany({
            where: { id: cleanupId, storageProvider: 'CLOUDINARY_UPLOADING' },
            data: { storageProvider: 'CLOUDINARY_CLEANUP', storageReference: privateRef },
        });
        return await prisma.$transaction(async (db) => {
            // Serialize uploads per account, including simultaneous first submissions.
            await db.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
            const previous = await db.verification.findFirst({
                where: { userId, documentType, ...(documentType === 'RC' ? { documentNumber } : {}) },
                orderBy: { createdAt: 'desc' },
                select: { status: true },
            });
            if (previous?.status === 'VERIFIED') throw new AppError('This document side is already verified.', 409);
            if (previous?.status === 'PENDING') throw new AppError('This document is already waiting for review.', 409);
            const id = randomUUID();
            const verification = await db.verification.create({
                data: { id, userId, documentType, documentNumber, documentUrl: '/api/admin/verification-documents/' + id, digiLockerId: privateRef, status: 'PENDING', createdAt: new Date() },
            });
            await db.privateDocumentCleanup.deleteMany({ where: { id: cleanupId, storageProvider: 'CLOUDINARY_CLEANUP' } });
            return verification;
        });
    } catch (error) {
        if (cleanupId && privateRef) {
            if (await deletePrivateImage(privateRef)) {
                await prisma.privateDocumentCleanup.deleteMany({ where: { id: cleanupId } }).catch((queueError) => {
                    console.error('[KYC] Private upload cleanup queue update failed.', queueError.name);
                });
            } else {
                await prisma.privateDocumentCleanup.updateMany({
                    where: { id: cleanupId }, data: { storageProvider: 'CLOUDINARY_CLEANUP' },
                }).catch((queueError) => console.error('[KYC] Private upload cleanup queue update failed.', queueError.name));
            }
        }
        throw error;
    } finally {
        fileBuffer.fill(0);
        sanitizedBuffer?.fill(0);
    }
}

// POST /api/verifications/submit — one independently reviewed document side.
export const submitVerification = async (req, res) => {
    try {
        const documentType = String(req.body?.documentType || '').trim().toUpperCase();
        if (!IDENTITY_TYPES.has(documentType)) throw new AppError('Choose a supported identity document side.', 400);
        if (req.body?.consent !== 'true') throw new AppError('Consent is required before submitting identity documents.', 400);
        if (!req.file) throw new AppError('Choose or capture a clear document photo.', 400);
        const redactionMasks = documentType.startsWith('AADHAAR_')
            ? validateAadhaarRedactionMasks(req.body?.redactionMasks)
            : null;
        await recordVerificationConsent(req.user.id);
        const verification = await saveSubmission({ userId: req.user.id, documentType, fileBuffer: req.file.buffer, redactionMasks });
        await notifyUser({
            userId: req.user.id, type: 'SYSTEM', title: 'Document submitted for review',
            body: `Your ${documentType.replace('_', ' ').toLowerCase()} photo is waiting for PickAndSync review.`,
            data: { verificationId: verification.id, documentType },
        });
        res.status(201).json({ success: true, data: publicSubmission(verification), message: 'Document submitted for manual review.' });
    } finally {
        req.file?.buffer?.fill(0);
    }
};

// POST /api/verifications/:id/withdraw — withdraw one pending document and schedule its private photo for deletion.
export const withdrawVerification = async (req, res) => {
    const record = await prisma.verification.findFirst({
        where: { id: req.params.id, userId: req.user.id },
        select: { id: true, userId: true, documentType: true, documentNumber: true, documentUrl: true, digiLockerId: true, status: true },
    });
    if (!record) throw new AppError('Verification submission not found.', 404);
    if (record.status !== 'PENDING') throw new AppError('Only pending submissions can be withdrawn.', 409);

    const changed = await prisma.verification.updateMany({
        where: { id: record.id, userId: req.user.id, status: 'PENDING' },
        data: { status: 'WITHDRAWN', rejectionReason: null, verifiedAt: null },
    });
    if (changed.count !== 1) throw new AppError('This submission has already been reviewed. Refresh its status.', 409);

    if (record.documentType === 'RC' && record.documentNumber) {
        await prisma.vehicle.updateMany({
            where: { ownerId: req.user.id, licensePlate: record.documentNumber, rcUrl: record.documentUrl },
            data: { rcUrl: null, isVerified: false },
        });
    }

    let deletionPending = false;
    try {
        if (await deletePrivateVerificationDocument(record)) {
            await prisma.verification.updateMany({
                where: { id: record.id, userId: req.user.id, status: 'WITHDRAWN' },
                data: { documentUrl: null, digiLockerId: null },
            });
        } else deletionPending = true;
    } catch {
        deletionPending = true;
    }
    if (deletionPending) console.warn('[KYC] Withdrawn document deletion queued for retry.');

    try {
        await notifyUser({
            userId: req.user.id, type: 'SYSTEM', title: 'Document submission withdrawn',
            body: deletionPending
                ? `Your ${record.documentType} submission was withdrawn; private photo deletion is queued for retry.`
                : `Your ${record.documentType} submission was withdrawn and its private photo was deleted.`,
            data: { verificationId: record.id, documentType: record.documentType },
        });
    } catch (error) {
        console.warn('[KYC] Withdrawal notice failed:', error.name);
    }
    res.json({
        success: true,
        data: { id: record.id, documentType: record.documentType, status: 'WITHDRAWN', deletionPending },
        message: deletionPending ? 'Submission withdrawn. Private photo deletion is queued for retry.' : 'Submission withdrawn and private photo deleted.',
    });
};

// POST /api/verifications/rc/upload — vehicle RC is always sent for human review.
export const uploadRcForOcr = async (req, res) => {
    try {
        const plate = String(req.body?.licensePlate || '').trim().toUpperCase();
        if (!plate) throw new AppError('Vehicle registration number is required.', 400);
        if (req.body?.consent !== 'true') throw new AppError('Consent is required before submitting vehicle documents.', 400);
        if (!req.file) throw new AppError('Choose or capture a clear RC photo.', 400);
        const vehicle = await prisma.vehicle.findFirst({ where: { ownerId: req.user.id, licensePlate: plate } });
        if (!vehicle) throw new AppError('Add this vehicle to your fleet before submitting its RC.', 404);
        assertRoadVehicle(vehicle);
        if (!Array.isArray(vehicle.images) || vehicle.images.length < 3) {
            throw new AppError('Upload at least three clear vehicle photos before submitting its RC.', 409);
        }
        await recordVerificationConsent(req.user.id);
        const verification = await saveSubmission({ userId: req.user.id, documentType: 'RC', documentNumber: plate, fileBuffer: req.file.buffer });
        await prisma.vehicle.update({ where: { id: vehicle.id }, data: { rcUrl: verification.documentUrl, isVerified: false } });
        await notifyUser({
            userId: req.user.id, type: 'SYSTEM', title: 'Vehicle RC submitted for review',
            body: 'Your vehicle registration document is waiting for PickAndSync review.',
            data: { verificationId: verification.id, documentType: 'RC', vehicleId: vehicle.id },
        });
        res.status(201).json({ success: true, data: { verification: publicSubmission(verification) }, message: 'RC submitted for manual review.' });
    } finally {
        req.file?.buffer?.fill(0);
    }
};

export const getVerificationStatus = async (req, res) => {
    const state = await getUserVerificationState(req.user.id);
    res.set('Cache-Control', 'private, no-store').json({ success: true, data: state });
};

export const getPolicyStatus = async (req, res) => {
    const policies = await prisma.policyAcceptance.findMany({ where: { userId: req.user.id }, orderBy: { acceptedAt: 'desc' } });
    const status = Object.fromEntries(Object.entries(POLICY_VERSIONS).map(([type, version]) => [
        type, policies.some((policy) => policy.policyType === type && policy.policyVersion === version),
    ]));
    res.json({ success: true, data: { policies, status, versions: POLICY_VERSIONS } });
};

export const acceptPolicy = async (req, res) => {
    const { policyType } = req.body;
    const version = POLICY_VERSIONS[policyType];
    if (!version) throw new AppError('Invalid policy type.', 400);
    const existing = await prisma.policyAcceptance.findFirst({ where: { userId: req.user.id, policyType, policyVersion: version } });
    if (existing) return res.json({ success: true, data: existing, message: 'Policy already accepted.' });
    const acceptance = await prisma.policyAcceptance.create({ data: { userId: req.user.id, policyType, policyVersion: version } });
    res.status(201).json({ success: true, data: acceptance });
};
