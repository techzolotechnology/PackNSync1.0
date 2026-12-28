// Keep overall analytics available during rolling deploys, before the additive
// campaign schema is deployed, or when the campaign reporting kill-switch is off.
export const campaignSchemaMissing = (error) => error?.code === '42P01'
    || (error?.code === 'P2010' && error?.meta?.code === '42P01');

const campaignReportingEnabled = () => process.env.WEBSITE_CAMPAIGN_REPORTING_ENABLED !== 'false';

export async function recordWebsiteGrowth(prisma, data) {
    const { event, source, landing, market, vehicle, campaign } = data;
    if (campaign && campaignReportingEnabled()) {
        try {
            await prisma.$executeRaw`
                WITH overall AS (
                    INSERT INTO "WebsiteGrowthDaily" ("day", "event", "source", "landing", "market", "vehicle", "count")
                    VALUES ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date, ${event}, ${source}, ${landing}, ${market}, ${vehicle}, 1)
                    ON CONFLICT ("day", "event", "source", "landing", "market", "vehicle")
                    DO UPDATE SET "count" = "WebsiteGrowthDaily"."count" + 1
                    RETURNING 1
                )
                INSERT INTO "WebsiteCampaignDaily" ("day", "event", "source", "campaign", "count")
                SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date, ${event}, ${source}, ${campaign}, 1
                FROM overall
                WHERE EXISTS (
                    SELECT 1 FROM "growth_workspaces" w
                    CROSS JOIN LATERAL jsonb_array_elements(
                        CASE WHEN jsonb_typeof(w.state->'drafts') = 'array' THEN w.state->'drafts' ELSE '[]'::jsonb END
                    ) AS draft(value)
                    WHERE w.id = 'pickandsync-growth'
                        AND draft.value->>'campaign' = ${campaign}
                        AND draft.value->>'channel' = ${source}
                        AND draft.value->>'status' = 'approved'
                )
                ON CONFLICT ("day", "event", "source", "campaign")
                DO UPDATE SET "count" = "WebsiteCampaignDaily"."count" + 1
            `;
            return;
        } catch (error) {
            // The CTE is one atomic statement, so a missing campaign table
            // cannot have already incremented the overall count.
            if (!campaignSchemaMissing(error)) throw error;
        }
    }
    await prisma.$executeRaw`
        INSERT INTO "WebsiteGrowthDaily" ("day", "event", "source", "landing", "market", "vehicle", "count")
        VALUES ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date, ${event}, ${source}, ${landing}, ${market}, ${vehicle}, 1)
        ON CONFLICT ("day", "event", "source", "landing", "market", "vehicle")
        DO UPDATE SET "count" = "WebsiteGrowthDaily"."count" + 1
    `;
}

export async function readCampaignActions(prisma) {
    if (!campaignReportingEnabled()) return { available: false, rows: [] };
    try {
        const rows = await prisma.$queryRaw`
            SELECT "campaign", "source", "event", SUM("count")::float8 AS "count"
            FROM "WebsiteCampaignDaily"
            WHERE "day" >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date - 29
            GROUP BY "campaign", "source", "event"
        `;
        return { available: true, rows };
    } catch (error) {
        if (!campaignSchemaMissing(error)) throw error;
        return { available: false, rows: [] };
    }
}

// Read-only, constant-size production feature probe. It checks the same report
// columns/permissions without reading any campaign rows or recording an action.
export async function probeCampaignReporting(prisma) {
    if (!campaignReportingEnabled()) return { status:'disabled', migrationRecorded:null };
    const [schema] = await prisma.$queryRaw`
        SELECT EXISTS (
            SELECT 1 FROM pg_class c
            WHERE c.oid = to_regclass('"WebsiteCampaignDaily"')
                AND c.relrowsecurity
                AND has_table_privilege(c.oid, 'SELECT')
                AND has_table_privilege(c.oid, 'INSERT')
                AND has_table_privilege(c.oid, 'UPDATE')
                AND has_table_privilege(to_regclass('"WebsiteGrowthDaily"'), 'INSERT')
                AND has_table_privilege(to_regclass('"WebsiteGrowthDaily"'), 'UPDATE')
                AND has_table_privilege(to_regclass('"growth_workspaces"'), 'SELECT')
        ) AS ready,
        to_regclass('_prisma_migrations') IS NOT NULL AS history
    `;
    if (!schema?.ready) return { status:'unavailable', migrationRecorded:false };
    // PostgreSQL resolves the same fields and checks read privileges, but WHERE
    // FALSE ensures no production data is touched (even by the aggregation).
    await prisma.$queryRaw`
        SELECT "campaign", "source", "event", SUM("count")::float8 AS "count"
        FROM "WebsiteCampaignDaily"
        WHERE FALSE
        GROUP BY "campaign", "source", "event"
    `;
    let migrationRecorded = false;
    if (schema.history) {
        const [migration] = await prisma.$queryRaw`
            SELECT EXISTS (
                SELECT 1 FROM "_prisma_migrations"
                WHERE "migration_name" = '20261228190000_website_campaign_growth'
                    AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
            ) AS applied
        `;
        migrationRecorded = migration?.applied === true;
    }
    return {
        status: process.env.NODE_ENV === 'production' && !migrationRecorded ? 'unavailable' : 'ready',
        migrationRecorded,
    };
}
