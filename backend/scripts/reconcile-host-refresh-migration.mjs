import 'dotenv/config';
import { reconcileHostRefreshMigration } from '../src/utils/reconcileHostRefreshMigration.js';

function redactDatabaseUrl(value) {
    return String(value).replace(/(postgres(?:ql)?:\/\/)[^\s/@]+@/gi, '$1[redacted]@');
}

await reconcileHostRefreshMigration().catch((error) => {
    console.error('[migrate] Could not reconcile the failed Host refresh migration:', {
        name: error.name,
        code: error.code,
        message: redactDatabaseUrl(error.message || error),
    });
    process.exitCode = 1;
});
