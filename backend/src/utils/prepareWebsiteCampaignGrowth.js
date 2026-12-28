import { readFile } from 'node:fs/promises';
import { markMigrationApplied } from './prismaMigration.js';

const migration = '20261228190000_website_campaign_growth';
export async function prepareWebsiteCampaignGrowth(prisma) {
    const applied = await prisma.$transaction(async (db) => {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(20261228190000::bigint)`;
        const [existing] = await db.$queryRaw`
            SELECT to_regclass('"WebsiteCampaignDaily"') IS NOT NULL AS ready
        `;
        if (!existing.ready) {
            const sql = await readFile(new URL(`../../prisma/migrations/${migration}/migration.sql`, import.meta.url), 'utf8');
            // The actual Prisma migration is explicitly transactional. This
            // fallback already executes within a Prisma transaction.
            for (const statement of sql.split(';').map((part) => part.trim()).filter(Boolean).filter(part => !/^(BEGIN|COMMIT)$/i.test(part))) {
                await db.$executeRawUnsafe(statement);
            }
        }
        const [security] = await db.$queryRaw`SELECT relrowsecurity AS enabled FROM pg_class WHERE oid = to_regclass('"WebsiteCampaignDaily"')`;
        if (!security?.enabled) await db.$executeRaw`ALTER TABLE "WebsiteCampaignDaily" ENABLE ROW LEVEL SECURITY`;
        const [history] = await db.$queryRaw`SELECT to_regclass('_prisma_migrations') IS NOT NULL AS ready`;
        if (!history.ready) return false;
        const [entry] = await db.$queryRaw`
            SELECT EXISTS (SELECT 1 FROM "_prisma_migrations"
                WHERE "migration_name" = ${migration} AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL) AS ready
        `;
        return entry.ready;
    });
    if (!applied) await markMigrationApplied(migration);
}
