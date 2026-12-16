import fs from 'node:fs/promises';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { sanitizeVerificationUpload } from '../middleware/verificationUpload.middleware.js';
import { assertRoadVehicle } from '../utils/vehicleCategories.js';
import { cloudinary, isCloudinaryConfigured } from '../utils/cloudinary.js';
import { POLICY_VERSIONS, getUserVerificationState } from '../utils/verificationHelpers.js';
import { notifyUser } from '../utils/notify.js';

const IDENTITY_TYPES = new Set(['AADHAAR_FRONT', 'AADHAAR_BACK', 'PAN_FRONT', 'PAN_BACK', 'DL_FRONT', 'DL_BACK']);

const publicSubmission = ({ id, documentType, status, rejectionReason, createdAt }) => ({
    id, documentType, status, rejectionReason, createdAt,
});

async function recordVerificationConsent(userId) {
    const policyType = 'VERIFICATION_DOCUMENT_REVIEW';
    const policyVersion = POLICY_VERSIONS[policyType];
    const accepted = await prisma.policyAcceptance.findFirst({ where: { userId, policyType, policyVersion } });
    if (!accepted) await prisma.policyAcceptance.create({ data: { userId, policyType, policyVersion } });
}

async function storePrivateImage(filePath) {
    if (!isCloudinaryConfigured()) throw new AppError('Secure document storage is temporarily unavailable. Please try again later.', 503);
    const uploaded = await cloudinary.uploader.upload(filePath, {
        folder: 'packandsync/verification', resource_type: 'image', type: 'authenticated',
    });
    return `cloudinary://${uploaded.public_id}`;
}

async function deletePrivateImage(reference) {
    const publicId = String(reference || '').replace(/^cloudinary:\/\//, '');
    if (!publicId || !isCloudinaryConfigured()) return;
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image', type: 'authenticated' }).catch(() => {});
}

async function saveSubmission({ userId, documentType, filePath, documentNumber = null }) {
    await sanitizeVerificationUpload(filePath);
    const privateRef = await storePrivateImage(filePath);
    try {
        const previous = await prisma.verification.findFirst({
            where: { userId, documentType, ...(documentType === 'RC' ? { documentNumber } : {}) },
            orderBy: { createdAt: 'desc' },
        });
        if (previous?.status === 'VERIFIED') throw new AppError('This document side is already verified.', 409);
        const record = previous
            ? await prisma.verification.update({
                where: { id: previous.id }, data: { documentNumber, documentUrl: `/api/admin/verification-documents/${previous.id}`, digiLockerId: privateRef, status: 'PENDING', verifiedAt: null, rejectionReason: null, createdAt: new Date() },
            })
            : await prisma.verification.create({
                data: { userId, documentType, documentNumber, documentUrl: null, digiLockerId: privateRef, status: 'PENDING' },
            });
        if (!record.documentUrl) {
            const linked = await prisma.verification.update({ where: { id: record.id }, data: { documentUrl: `/api/admin/verification-documents/${record.id}` } });
            if (previous?.digiLockerId && previous.digiLockerId !== privateRef) await deletePrivateImage(previous.digiLockerId);
            return linked;
        }
        if (previous?.digiLockerId && previous.digiLockerId !== privateRef) await deletePrivateImage(previous.digiLockerId);
        return record;
    } catch (error) {
        await deletePrivateImage(privateRef);
        throw error;
    }
}

// POST /api/verifications/submit — one independently reviewed document side.
export const submitVerification = async (req, res) => {
    try {
        const documentType = String(req.body?.documentType || '').trim().toUpperCase();
        if (!IDENTITY_TYPES.has(documentType)) throw new AppError('Choose a supported identity document side.', 400);
        if (req.body?.consent !== 'true') throw new AppError('Consent is required before submitting identity documents.', 400);
        if (!req.file) throw new AppError('Choose or capture a clear document photo.', 400);
        await recordVerificationConsent(req.user.id);
        const verification = await saveSubmission({ userId: req.user.id, documentType, filePath: req.file.path });
        await notifyUser({
            userId: req.user.id, type: 'SYSTEM', title: 'Document submitted for review',
            body: `Your ${documentType.replace('_', ' ').toLowerCase()} photo is waiting for PickAndSync review.`,
            data: { verificationId: verification.id, documentType },
        });
        res.status(201).json({ success: true, data: publicSubmission(verification), message: 'Document submitted for manual review.' });
    } finally {
        if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
    }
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
        const verification = await saveSubmission({ userId: req.user.id, documentType: 'RC', documentNumber: plate, filePath: req.file.path });
        await prisma.vehicle.update({ where: { id: vehicle.id }, data: { rcUrl: verification.documentUrl, isVerified: false } });
        await notifyUser({
            userId: req.user.id, type: 'SYSTEM', title: 'Vehicle RC submitted for review',
            body: 'Your vehicle registration document is waiting for PickAndSync review.',
            data: { verificationId: verification.id, documentType: 'RC', vehicleId: vehicle.id },
        });
        res.status(201).json({ success: true, data: { verification: publicSubmission(verification) }, message: 'RC submitted for manual review.' });
    } finally {
        if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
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
