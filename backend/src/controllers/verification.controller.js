import { unlink } from 'node:fs/promises';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { removeVerificationUpload, sanitizeVerificationUpload } from '../middleware/verificationUpload.middleware.js';
import { assertRoadVehicle, ROAD_TYPES } from '../utils/vehicleCategories.js';
import { POLICY_VERSIONS, getUserVerificationState } from '../utils/verificationHelpers.js';
import { notifyUser } from '../utils/notify.js';
import { deleteVerificationAsset, isLocalVerificationAsset, storeVerificationAsset } from '../utils/verificationAssets.js';
import { flushVerificationAssetCleanup, queueVerificationAssetCleanup } from '../utils/verificationAssetCleanup.js';
import { lockVehicleVerification } from '../utils/vehicleVerificationLock.js';
import { isCanonicalUuid } from '../utils/identifiers.js';

const KYC_DOCUMENT_TYPES = new Set(['AADHAAR', 'PAN', 'DL', 'RC']);

// POST /api/verifications/documents — user-consented private document review
export const submitVerificationDocuments = async (req, res) => {
    const front = req.files?.front?.[0];
    const back = req.files?.back?.[0];
    const vehiclePhotos = req.files?.vehiclePhotos || [];
    const files = [front, back, ...vehiclePhotos].filter(Boolean);
    const storedAssets = [];
    const keepLocalPaths = new Set();
    let databaseCommitted = false;
    try {
        const documentType = String(req.body?.documentType || '').toUpperCase();
        if (!KYC_DOCUMENT_TYPES.has(documentType)) throw new AppError('Choose Aadhaar, PAN, driving licence, or vehicle RC.', 400);
        if (req.body?.consent !== 'true') throw new AppError('Consent to the document review notice is required.', 400);
        if (!front || !back) throw new AppError('Upload both the front and back of the document.', 400);
        if (documentType === 'RC' && vehiclePhotos.length < 3) throw new AppError('Upload at least three clear photos of the vehicle.', 400);
        if (documentType !== 'RC' && vehiclePhotos.length) throw new AppError('Vehicle photos are only accepted with an RC submission.', 400);

        const policy = await prisma.policyAcceptance.findFirst({
            where: { userId: req.user.id, policyType: 'KYC_DOCUMENTS', policyVersion: POLICY_VERSIONS.KYC_DOCUMENTS },
        });
        if (!policy) throw new AppError('Read and accept the document review notice before uploading.', 403);

        let vehicle = null;
        if (documentType === 'RC') {
            const vehicleId = String(req.body?.vehicleId || '');
            if (!isCanonicalUuid(vehicleId)) throw new AppError('Choose a valid vehicle for this RC.', 400);
            vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, ownerId: req.user.id } });
            if (!vehicle) throw new AppError('Vehicle not found in your fleet.', 404);
            assertRoadVehicle(vehicle);
        }

        const documentNumber = vehicle?.licensePlate || null;
        const existing = await prisma.verification.findFirst({
            where: { userId: req.user.id, documentType, ...(documentType === 'RC' ? { documentNumber } : {}) },
            orderBy: { createdAt: 'desc' },
            include: { assets: true },
        });
        if (existing?.status === 'VERIFIED') throw new AppError('This document is already verified.', 409);
        if (existing?.status === 'PENDING') throw new AppError('This document is already waiting for review.', 409);

        for (const file of files) await sanitizeVerificationUpload(file.path);
        const labelledFiles = [
            { side: 'FRONT', file: front },
            { side: 'BACK', file: back },
            ...vehiclePhotos.map((file, index) => ({ side: `VEHICLE_${index + 1}`, file })),
        ];
        for (const item of labelledFiles) {
            const stored = await storeVerificationAsset(item.file);
            storedAssets.push({ ...stored, side: item.side });
        }

        const verification = await prisma.$transaction(async (tx) => {
            if (documentType === 'RC') await lockVehicleVerification(tx, vehicle.id);
            const record = existing
                ? await tx.verification.update({
                    where: { id: existing.id },
                    data: { documentNumber, documentUrl: null, digiLockerId: null, status: 'PENDING', verifiedAt: null, rejectionReason: null },
                })
                : await tx.verification.create({
                    data: { userId: req.user.id, documentType, documentNumber, status: 'PENDING' },
                });
            if (existing?.assets?.length) await queueVerificationAssetCleanup(tx, existing.assets);
            await tx.verificationAsset.deleteMany({ where: { verificationId: record.id } });
            await tx.verificationAsset.createMany({
                data: storedAssets.map(({ side, storageKey, mimeType, byteSize }) => ({
                    verificationId: record.id, side, storageKey, mimeType, byteSize,
                })),
            });
            if (documentType === 'RC') {
                const changedVehicle = await tx.vehicle.updateMany({
                    where: { id: vehicle.id, ownerId: req.user.id, type: { in: ROAD_TYPES } },
                    data: { rcUrl: null, isVerified: false },
                });
                if (changedVehicle.count !== 1) throw new AppError('Vehicle changed while its RC was submitted. Refresh the fleet and retry.', 409);
                await tx.rentalListing.updateMany({ where: { vehicleId: vehicle.id }, data: { isActive: false } });
            }
            return record;
        });
        databaseCommitted = true;
        storedAssets.filter((asset) => isLocalVerificationAsset(asset.storageKey))
            .forEach((asset) => keepLocalPaths.add(`${asset.storageKey.slice('local-verification:'.length)}`));

        if (existing?.assets?.length) {
            try {
                const cleanup = await flushVerificationAssetCleanup(existing.assets.map((asset) => asset.storageKey));
                if (cleanup.retrying) console.error('[KYC] Replaced private files remain queued for cleanup.');
            } catch {
                console.error('[KYC] Replaced private files remain queued for cleanup.');
            }
        }
        if (existing?.documentUrl) removeVerificationUpload(existing.documentUrl);
        await notifyUser({
            userId: req.user.id,
            type: 'SYSTEM',
            title: 'Documents sent for review',
            body: `Your ${documentType} documents${documentType === 'RC' ? ' and vehicle photos' : ''} are waiting for PickAndSync review.`,
            data: { verificationId: verification.id, documentType },
        });

        res.status(201).json({
            success: true,
            data: { id: verification.id, documentType, status: verification.status, createdAt: verification.createdAt },
            message: 'Documents sent for private review.',
        });
    } catch (error) {
        if (!databaseCommitted && storedAssets.length) {
            try {
                await queueVerificationAssetCleanup(prisma, storedAssets);
                const cleanup = await flushVerificationAssetCleanup(storedAssets.map((asset) => asset.storageKey));
                if (cleanup.retrying) console.error('[KYC] Uncommitted private files remain queued for cleanup.');
            } catch {
                const results = await Promise.allSettled(storedAssets.map((asset) => deleteVerificationAsset(asset.storageKey)));
                if (results.some((result) => result.status === 'rejected')) {
                    console.error('[KYC] Could not persist cleanup for uncommitted private files.');
                }
            }
        }
        throw error;
    } finally {
        for (const file of files) {
            if (keepLocalPaths.has(file.filename)) continue;
            try { await unlink(file.path); } catch { /* already removed or sanitized */ }
        }
    }
};

// GET /api/verifications/status
export const getVerificationStatus = async (req, res) => {
    const state = await getUserVerificationState(req.user.id);
    const safeRecord = (record) => ({
        id: record.id,
        documentType: record.documentType,
        status: record.status,
        verifiedAt: record.verifiedAt,
        rejectionReason: record.rejectionReason,
        createdAt: record.createdAt,
    });
    const verifications = state.verifications.map(safeRecord);
    const latestByType = Object.fromEntries(
        Object.entries(state.latestByType).map(([type, record]) => [type, safeRecord(record)]),
    );
    res.set('Cache-Control', 'private, no-store').json({
        success: true,
        data: { ...state, verifications, latestByType },
    });
};

// GET /api/verifications/policies/status
export const getPolicyStatus = async (req, res) => {
    const policies = await prisma.policyAcceptance.findMany({
        where: { userId: req.user.id },
        orderBy: { acceptedAt: 'desc' },
    });

    const status = Object.fromEntries(
        Object.entries(POLICY_VERSIONS).map(([policyType, version]) => [
            policyType,
            policies.some((p) => p.policyType === policyType && p.policyVersion === version),
        ])
    );

    res.set('Cache-Control', 'private, no-store').json({ success: true, data: { policies, status, versions: POLICY_VERSIONS } });
};

// POST /api/verifications/policies/accept
export const acceptPolicy = async (req, res) => {
    const { policyType } = req.body;
    const version = POLICY_VERSIONS[policyType];
    if (!version) throw new AppError('Invalid policy type.', 400);

    const existing = await prisma.policyAcceptance.findFirst({
        where: { userId: req.user.id, policyType, policyVersion: version },
    });
    if (existing) {
        return res.json({ success: true, data: existing, message: 'Policy already accepted.' });
    }

    const acceptance = await prisma.policyAcceptance.create({
        data: { userId: req.user.id, policyType, policyVersion: version },
    });

    res.status(201).json({ success: true, data: acceptance });
};
