import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const readHtml = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

describe('static-site content security policy', () => {
    it('allows required home-page providers and blocks objects', () => {
        const html = readHtml('index.html');
        const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];

        expect(policy).toBeTruthy();
        expect(policy).toContain("object-src 'none'");
        expect(policy).toContain('https://api.pickandsync.com');
        expect(policy).toContain('https://maps.googleapis.com');
        expect(policy).toContain('https://*.cashfree.com');
        expect(policy).toContain('https://photon.komoot.io');
        expect(policy).not.toMatch(/img-src[^;]*\shttps:(?:\s|;)/);

        const jsonLd = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
        const hash = createHash('sha256').update(jsonLd).digest('base64');
        expect(policy).toContain(`'sha256-${hash}'`);
    });

    it('protects the nearby-vehicles document too', () => {
        const html = readHtml('nearby-vehicles.html');
        const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];

        expect(policy).toBeTruthy();
        expect(policy).toContain("object-src 'none'");
        expect(policy).toContain('https://api.pickandsync.com');
        expect(policy).toContain('https://photon.komoot.io');
    });
});
