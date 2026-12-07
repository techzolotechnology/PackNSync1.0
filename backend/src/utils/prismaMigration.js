import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const require = createRequire(import.meta.url);
const run = promisify(execFile);
const schemaFile = fileURLToPath(new URL('../../prisma/schema.prisma', import.meta.url));

export function sessionPoolerUrl(databaseUrl) {
    const url = new URL(databaseUrl);
    if (url.hostname.endsWith('.pooler.supabase.com')) {
        if (url.port === '6543') url.port = '5432';
        url.searchParams.delete('pgbouncer');
    }
    return url.href;
}

export function markMigrationApplied(migration, url = process.env.DIRECT_URL || process.env.DATABASE_URL) {
    return run(process.execPath, [
        require.resolve('prisma'), 'migrate', 'resolve', '--applied', migration, '--schema', schemaFile,
    ], {
        timeout: 30_000,
        windowsHide: true,
        env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
    });
}
