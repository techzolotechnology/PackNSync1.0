import { describe, expect, it, vi } from 'vitest';

const { prisma } = vi.hoisted(() => ({
    prisma: {
        verification: { findMany: vi.fn() },
        policyAcceptance: { findMany: vi.fn() },
    },
}));
vi.mock('./prisma.js', () => ({ prisma }));

const { buildVerificationState, getUserVerificationState } = await import('./verificationHelpers.js');
const docs = ['AADHAAR_FRONT', 'AADHAAR_BACK', 'PAN_FRONT', 'PAN_BACK', 'DL_FRONT', 'DL_BACK'];
const records = (...types) => types.map((documentType, index) => ({
    id: String(index), documentType, status: 'VERIFIED', createdAt: new Date(index),
}));

describe('manual identity verification state', () => {
    it('loads only the signed-in user’s status fields, never private document references', async () => {
        prisma.verification.findMany.mockResolvedValue([]);
        prisma.policyAcceptance.findMany.mockResolvedValue([]);

        await getUserVerificationState('user-1');

        expect(prisma.verification.findMany).toHaveBeenCalledWith({
            where: { userId: 'user-1' }, orderBy: { createdAt: 'desc' },
            select: { id: true, documentType: true, documentNumber: true, status: true, rejectionReason: true, verifiedAt: true, createdAt: true },
        });
        expect(prisma.policyAcceptance.findMany).toHaveBeenCalledWith({ where: { userId: 'user-1' }, orderBy: { acceptedAt: 'desc' } });
    });

    it('requires all four identity document sides before enabling identity features', () => {
        const state = buildVerificationState(records(...docs.slice(0, 3)), []);
        expect(state.isFullyVerified).toBe(false);
        expect(state.isDriverVerified).toBe(false);
        expect(buildVerificationState(records(...docs.slice(0, 4)), []).isFullyVerified).toBe(true);
    });

    it('requires both driving licence sides only for driver verification', () => {
        const identityOnly = buildVerificationState(records(...docs.slice(0, 4)), []);
        expect(identityOnly.isFullyVerified).toBe(true);
        expect(identityOnly.isDriverVerified).toBe(false);
        expect(buildVerificationState(records(...docs), []).isDriverVerified).toBe(true);
    });

    it('treats a withdrawn identity document as missing and available for resubmission', () => {
        const state = buildVerificationState([{ documentType: 'AADHAAR_FRONT', status: 'WITHDRAWN', createdAt: new Date() }]);
        expect(state.hasMissingKyc).toBe(true);
        expect(state.isFullyVerified).toBe(false);
        expect(state.hasPendingKyc).toBe(false);
    });

    it('uses the newest review decision for each document side', () => {
        const state = buildVerificationState([
            ...records(...docs.slice(0, 4)),
            { id: 'newer', documentType: 'PAN_BACK', status: 'REJECTED', createdAt: new Date(100) },
        ], []);
        expect(state.isFullyVerified).toBe(false);
        expect(state.latestByType.PAN_BACK.status).toBe('REJECTED');
        expect(state.hasRejectedKyc).toBe(true);
    });
});
