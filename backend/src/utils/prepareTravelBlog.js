import { readFile } from 'node:fs/promises';
import { markMigrationApplied, sessionPoolerUrl } from './prismaMigration.js';

const migration = '20261207120000_community_travel_blog';
const migrationFile = new URL('../../prisma/migrations/' + migration + '/migration.sql', import.meta.url);

export async function prepareTravelBlog(prisma) {
    // The active Render service starts Node directly and skips Prisma's deploy command.
    const recorded = await prisma.$transaction(async (db) => {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(20261207120000::bigint)`;
        await db.$executeRaw`SET LOCAL lock_timeout = '4s'`;
        const [state] = await db.$queryRaw`
            SELECT to_regclass('"TravelBlogPost"') IS NOT NULL AS ready,
                to_regclass('_prisma_migrations') IS NOT NULL AS history
        `;
        if (!state.ready) {
            const sql = await readFile(migrationFile, 'utf8');
            for (const statement of sql.split(';').map((part) => part.trim()).filter(Boolean)) {
                await db.$executeRawUnsafe(statement);
            }
        }
        if (!state.history) return false;
        const [entry] = await db.$queryRaw`
            SELECT EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = ${migration}
                AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL) AS applied
        `;
        return entry.applied;
    }, { timeout: 12_000 });

    if (recorded) return;
    try {
        await markMigrationApplied(migration, sessionPoolerUrl(process.env.DATABASE_URL));
    } catch (error) {
        if (!String(error.stderr).includes('P3008')) throw error;
    }
    console.log('[migrate] Community travel blog schema ready');
}
