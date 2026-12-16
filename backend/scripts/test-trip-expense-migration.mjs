import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required for the isolated migration check.');

const schema = `trip_expense_migration_${randomUUID().replaceAll('-', '')}`;
const baseClient = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const schemaUrl = new URL(databaseUrl);
schemaUrl.searchParams.set('schema', schema);
let db;

try {
    await baseClient.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    db = new PrismaClient({ datasources: { db: { url: schemaUrl.toString() } } });
    await db.$executeRawUnsafe(`CREATE TYPE "ExpenseCategory" AS ENUM ('ACCOMMODATION', 'TRANSPORT', 'FOOD', 'ACTIVITY', 'SHOPPING', 'OTHER')`);
    await db.$executeRawUnsafe('CREATE TABLE "trips" ("id" TEXT PRIMARY KEY)');
    await db.$executeRawUnsafe('CREATE TABLE "users" ("id" TEXT PRIMARY KEY)');
    await db.$executeRawUnsafe(`CREATE TABLE "expenses" (
        "id" TEXT PRIMARY KEY, "tripId" TEXT NOT NULL, "payerId" TEXT NOT NULL,
        "title" TEXT NOT NULL, "amount" DOUBLE PRECISION NOT NULL,
        "currency" TEXT NOT NULL DEFAULT 'USD', "category" "ExpenseCategory" NOT NULL DEFAULT 'OTHER',
        "date" TIMESTAMP(3) NOT NULL
    )`);
    await db.$executeRawUnsafe(`INSERT INTO "trips" ("id") VALUES ('trip-1')`);
    await db.$executeRawUnsafe(`INSERT INTO "users" ("id") VALUES ('payer-1'), ('friend-1')`);
    await db.$executeRawUnsafe(`INSERT INTO "expenses" ("id", "tripId", "payerId", "title", "amount", "currency", "date")
        VALUES ('legacy-expense', 'trip-1', 'payer-1', 'Legacy fuel', 42.5, 'USD', CURRENT_TIMESTAMP)`);

    const migration = await readFile(new URL('../prisma/migrations/20261206120000_trip_expense_settlements/migration.sql', import.meta.url), 'utf8');
    for (const statement of migration.split(';').map((part) => part.trim()).filter(Boolean)) {
        await db.$executeRawUnsafe(statement);
    }

    const legacy = await db.$queryRawUnsafe(`SELECT "currency", "requestId" FROM "expenses" WHERE "id" = 'legacy-expense'`);
    if (legacy.length !== 1 || legacy[0].currency !== 'USD' || legacy[0].requestId !== null) {
        throw new Error('The migration did not preserve the existing expense row.');
    }

    await db.$executeRawUnsafe(`INSERT INTO "trip_settlements" ("id", "tripId", "senderId", "recipientId", "amountMinor", "upiId", "updatedAt")
        VALUES ('payment-1', 'trip-1', 'payer-1', 'friend-1', 100, 'friend@bank', CURRENT_TIMESTAMP)`);
    let duplicatePendingPairRejected = false;
    try {
        await db.$executeRawUnsafe(`INSERT INTO "trip_settlements" ("id", "tripId", "senderId", "recipientId", "amountMinor", "upiId", "updatedAt")
            VALUES ('payment-2', 'trip-1', 'friend-1', 'payer-1', 100, 'payer@bank', CURRENT_TIMESTAMP)`);
    } catch (error) {
        duplicatePendingPairRejected = error.code === '23505'
            || (error.code === 'P2010' && error.meta?.code === '23505');
    }
    if (!duplicatePendingPairRejected) throw new Error('The migration did not prevent a second open payment for the same member pair.');

    await db.$executeRawUnsafe(`UPDATE "trip_settlements" SET "status" = 'CANCELLED' WHERE "id" = 'payment-1'`);
    await db.$executeRawUnsafe(`INSERT INTO "trip_settlements" ("id", "tripId", "senderId", "recipientId", "amountMinor", "upiId", "updatedAt")
        VALUES ('payment-2', 'trip-1', 'friend-1', 'payer-1', 100, 'payer@bank', CURRENT_TIMESTAMP)`);
    console.log('Trip expense settlement migration preserved legacy expenses and enforced pending-payment constraints.');
} finally {
    await db?.$disconnect();
    await baseClient.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {});
    await baseClient.$disconnect();
}
