import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const blocked = 'android.permission.SYSTEM_ALERT_WINDOW';

for (const app of ['apps/mobile', 'apps/host-mobile']) {
  const config = JSON.parse(await readFile(`${app}/app.json`, 'utf8'));
  const blockedPermissions = config.expo?.android?.blockedPermissions ?? [];
  assert(
    blockedPermissions.includes(blocked),
    `${app} must block ${blocked} in release manifests`,
  );
}

console.log('Both Android app configs block SYSTEM_ALERT_WINDOW.');
