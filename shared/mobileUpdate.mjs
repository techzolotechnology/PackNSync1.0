export const STORE_APPS = Object.freeze({
  customer: 'com.packandsync.app',
  host: 'com.pickandsync.host',
});
export const RELEASE_MANIFEST_URL = 'https://pickandsync.com/mobile-releases.json';
const toCode = (value) => {
  if (!/^[1-9]\d*$/.test(String(value ?? ''))) return null;
  const code = Number(value);
  return Number.isSafeInteger(code) && code <= 2100000000 ? code : null;
};

export function availableUpdate(manifest, app, applicationId, installedCode) {
  const packageName = STORE_APPS[app];
  const current = toCode(installedCode);
  const release = manifest?.schemaVersion === 1 ? manifest.android?.[app] : null;
  const latest = toCode(release?.versionCode);
  if (!packageName || applicationId !== packageName || !current || !latest ||
      release?.packageName !== packageName || latest <= current) return null;
  return { versionCode: latest, playUrl: 'https://play.google.com/store/apps/details?id=' + packageName };
}