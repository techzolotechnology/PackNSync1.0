import { randomBytes } from 'node:crypto';

const escapeHtml = (value) => String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const serializeInlineJson = (value) => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) => ({
    '<': '\\u003c',
    '>': '\\u003e',
    '&': '\\u0026',
    '\u2028': '\\u2028',
    '\u2029': '\\u2029',
}[character]));

export function sendUberOAuthCallbackPage(res, { type, reason, status = 200 }) {
    const nonce = randomBytes(24).toString('base64url');
    const message = { type, ...(reason ? { reason: String(reason).slice(0, 240) } : {}) };
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Uber account connection</title></head><body><script nonce="${nonce}">window.opener?.postMessage(${serializeInlineJson(message)}, '*');window.close();</script><p>${escapeHtml(reason || (type === 'UBER_CONNECTED' ? 'Uber connected. You can close this tab.' : 'Uber connection failed.'))}</p></body></html>`;

    return res.status(status)
        .set({
            'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'`,
            'Cache-Control': 'no-store, max-age=0',
            Pragma: 'no-cache',
            'Referrer-Policy': 'no-referrer',
        })
        .type('html')
        .send(html);
}
