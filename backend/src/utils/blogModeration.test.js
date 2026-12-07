import { afterEach, describe, expect, it, vi } from 'vitest';
import { screenBlogDraft, validateBlogDraft } from './blogModeration.js';

const draft = {
    title: 'A weekend in the hills',
    body: 'We took an early train, stayed at a homestay and walked through the market before lunch. Pack a light layer for the cool mornings.',
};

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe('travel blog screening', () => {
    it('preserves the author’s plain text and line breaks', () => {
        const body = draft.body + '\n\nनाश्ता अच्छा था।';
        expect(validateBlogDraft({ title: ' ' + draft.title, body })).toEqual({ ...draft, body });
    });

    it.each(['<strong>Sample</strong>', '&lt;strong&gt;', 'https://example.test', 'example.test', 'person@example.test', '(000) 555-0101'])(
        'rejects prohibited content before screening: %s', (value) => {
            expect(() => validateBlogDraft({ ...draft, body: draft.body + ' ' + value })).toThrow();
        },
    );

    it('rejects fields authors cannot set', () => {
        expect(() => validateBlogDraft({ ...draft, status: 'PUBLISHED' })).toThrow();
    });

    it.each([[false, 'CLEAR'], [true, 'FLAGGED'], [null, 'UNAVAILABLE']])('handles provider flag %s', async (flagged, expected) => {
        vi.stubEnv('OPENAI_API_KEY', 'sk-local-test');
        const fetch = vi.fn(async () => Response.json({ results: [{ flagged }] }));
        vi.stubGlobal('fetch', fetch);
        await expect(screenBlogDraft(draft)).resolves.toBe(expected);
        const [url, options] = fetch.mock.calls[0];
        expect(url).toBe('https://api.openai.com/v1/moderations');
        expect(JSON.parse(options.body)).toEqual({
            model: 'omni-moderation-latest',
            input: draft.title + '\n\n' + draft.body,
        });
    });

    it('reports unavailable when the provider fails or is unconfigured', async () => {
        vi.stubEnv('OPENAI_API_KEY', 'sk-local-test');
        const fetch = vi.fn(async () => { throw new Error('Network unavailable'); });
        vi.stubGlobal('fetch', fetch);
        await expect(screenBlogDraft(draft)).resolves.toBe('UNAVAILABLE');
        vi.stubEnv('OPENAI_API_KEY', '');
        await expect(screenBlogDraft(draft)).resolves.toBe('UNAVAILABLE');
        expect(fetch).toHaveBeenCalledTimes(1);
    });
});
