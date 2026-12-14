import { readFile } from 'node:fs/promises';
import { markMigrationApplied, sessionPoolerUrl } from './prismaMigration.js';

const migration = '20261214120000_offer_claims';
const migrationFile = new URL(`../../prisma/migrations/${migration}/migration.sql`, import.meta.url);

export async function prepareOfferClaims(prisma) {
    const recorded = await prisma.$transaction(async (db) => {
        await db.$executeRaw`SET LOCAL lock_timeout = '4s'`;
        await db.$executeRaw`SELECT pg_advisory_xact_lock(20261214120000::bigint)`;
        const [state] = await db.$queryRaw`
            SELECT to_regclass('_prisma_migrations') IS NOT NULL AS history,
                EXISTS (
                    SELECT 1 FROM pg_attribute
                    WHERE attrelid = to_regclass('offer_recipients')
                        AND attname = 'claimedAt' AND NOT attisdropped
                ) AS ready
        `;
        if (!state.ready) await db.$executeRawUnsafe(await readFile(migrationFile, 'utf8'));
        if (!state.history) return false;
        const [entry] = await db.$queryRaw`
            SELECT EXISTS (
                SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = ${migration}
                    AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
            ) AS applied
        `;
        return entry.applied;
    }, { timeout: 12_000 });

    if (recorded) return;
    try {
        await markMigrationApplied(migration, sessionPoolerUrl(process.env.DATABASE_URL));
    } catch (error) {
        if (!String(error.stderr).includes('P3008')) throw error;
    }
    console.log('[migrate] Offer claims schema ready');
}
