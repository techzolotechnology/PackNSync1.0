import { readFileSync } from 'node:fs';

const id = process.argv[2];
if (!/^[a-zA-Z0-9-]{1,64}$/.test(id || '')) throw Error('Supply a public trip ID');
const go = 'https://go.pickandsync.com';
const site = 'https://pickandsync.com/trips/' + id;
const signing = readFileSync(new URL('./wrangler.toml', import.meta.url), 'utf8')
    .match(/^ANDROID_APP_SHA256_CERT_FINGERPRINTS = "([^"]+)"/m)[1].split(',');
const android = 'Mozilla/5.0 (Linux; Android 14)';
const get = (url, agent = 'Mozilla/5.0') => fetch(url, {
    redirect: 'manual', headers: { 'user-agent': agent }, signal: AbortSignal.timeout(20000),
});

async function check(name, response, validate) {
    try {
        const r = await response;
        if (await validate(r)) return console.log('PASS', name);
        console.error('FAIL', name, 'HTTP', r.status);
    } catch {
        console.error('FAIL', name, 'request or response error');
    }
    process.exitCode = 1;
}

const trip = get('https://api.pickandsync.com/api/trips/' + id).then(async r => {
    const data = r.ok ? (await r.json()).data : null;
    return { status: r.status, data };
});
const app = go + '/a/t/' + id;
const query = '?invite=synthetic-check';
const redirect = expected => r => r.status === 302 && r.headers.get('location') === expected;
const fallbackLink = 'https://api.pickandsync.com/share/trips/' + id + '?openApp=1';
await Promise.all([
    check('API website link', trip, r => r.data?.shareUrl === site),
    check('API direct Android link', trip, r => [app, fallbackLink].includes(r.data?.appShareUrl)),
    check('API fallback intent', get(fallbackLink, android), r =>
        r.status === 302 && r.headers.get('location') ===
        'intent://go.pickandsync.com/a/t/' + id +
        '#Intent;scheme=https;package=com.packandsync.app;S.browser_fallback_url=' +
        encodeURIComponent(site) + ';end'),
    check('API fallback browser', get(fallbackLink), redirect(site)),
    check('Play app association', get(go + '/.well-known/assetlinks.json'), async r =>
        r.status === 200 && r.headers.get('content-type')?.includes('application/json') &&
        (await r.json()).some(({ relation, target }) =>
            relation.includes('delegate_permission/common.handle_all_urls') &&
            target.namespace === 'android_app' && target.package_name === 'com.packandsync.app' &&
            signing.every(hash => target.sha256_cert_fingerprints.includes(hash)))),
    check('Browser fallback', get(app + query), redirect(site + query)),
    check('Website share on Android', get(go + '/t/' + id, android), redirect(site)),
    check('Android intent and fallback', get(app + query, android),
        redirect('intent://go.pickandsync.com/a/t/' + id + query +
            '#Intent;scheme=https;package=com.packandsync.app;S.browser_fallback_url=' +
            encodeURIComponent(site + query) + ';end')),
]);

