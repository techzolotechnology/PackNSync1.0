import { describe, expect, it } from 'vitest';
import { isCanonicalUuid } from './identifiers.js';

describe('isCanonicalUuid', () => {
    it('accepts canonical UUIDs and rejects malformed URL identifiers', () => {
        expect(isCanonicalUuid('00000000-0000-4000-8000-000000000001')).toBe(true);
        expect(isCanonicalUuid('AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA')).toBe(true);
        expect(isCanonicalUuid('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).toBe(false);
        expect(isCanonicalUuid('aaaaaaaa--aaaa-aaaa-aaaa-aaaaaaaaaaaa')).toBe(false);
        expect(isCanonicalUuid('../admin')).toBe(false);
        expect(isCanonicalUuid(null)).toBe(false);
    });
});
