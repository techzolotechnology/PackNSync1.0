import { prisma } from './prisma.js';
import { deleteVerificationAsset } from './verificationAssets.js';

export async function queueVerificationAssetCleanup(client, assets) {
    const storageKeys = [...new Set((assets || []).map((asset) => asset?.storageKey).filter(Boolean))];
    if (!storageKeys.length) return 0;
    const result = await client.verificationAssetCleanup.createMany({
        data: storageKeys.map((storageKey) => ({ storageKey })),
        skipDuplicates: true,
    });
    return result.count;
}

export async function flushVerificationAssetCleanup(storageKeys = null) {
    const records = await prisma.verificationAssetCleanup.findMany({
        where: {
            nextAttemptAt: { lte: new Date() },
            ...(Array.isArray(storageKeys) ? { storageKey: { in: storageKeys } } : {}),
        },
        orderBy: { createdAt: 'asc' },
        take: 100,
    });
    let deleted = 0;
    let retrying = 0;
    for (const record of records) {
        try {
            await deleteVerificationAsset(record.storageKey);
            await prisma.verificationAssetCleanup.deleteMany({ where: { id: record.id } });
            deleted += 1;
        } catch {
            const attempts = record.attempts + 1;
            const delayMinutes = Math.min(24 * 60, 2 ** Math.min(attempts, 10));
            await prisma.verificationAssetCleanup.updateMany({
                where: { id: record.id },
                data: {
                    attempts: { increment: 1 },
                    lastAttemptAt: new Date(),
                    nextAttemptAt: new Date(Date.now() + delayMinutes * 60 * 1000),
                },
            });
            retrying += 1;
        }
    }
    return { checked: records.length, deleted, retrying };
}
