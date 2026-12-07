import { AppError } from './AppError.js';
import { isOpenAiConfigured } from './exploreLlm.js';

const markup = /[<>]|&(?:[a-z][a-z0-9]*|#[0-9]+|#x[0-9a-f]+);/i;
const links = /(?:https?|ftp|mailto|tel|data|javascript|upi)\s*:\s*|www\.|(?:[\p{L}\p{N}-]+\.)+\p{L}{2,63}\b/iu;
const contact = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}|(?<!\p{Nd})(?:\p{Nd}[ ().-]*){10,15}(?!\p{Nd})/u;
const forbiddenControls = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/u;

export function validateBlogDraft(input) {
    if (!input || Object.keys(input).length !== 2 || typeof input.title !== 'string' || typeof input.body !== 'string') {
        throw new AppError('Provide a title and a plain-text story.', 400);
    }
    const title = input.title.trim();
    const body = input.body.trim();
    if (title.length < 8 || title.length > 120 || /[\r\n]/.test(title) || body.length < 100 || body.length > 10_000) {
        throw new AppError('Use an 8–120 character title and a 100–10,000 character story.', 400);
    }
    const check = (title + '\n' + body).normalize('NFKC').replace(/\p{Cf}/gu, '');
    if (forbiddenControls.test(title + body) || markup.test(check)) {
        throw new AppError('Use plain text without HTML, scripts or markup.', 400);
    }
    if (links.test(check) || contact.test(check)) {
        throw new AppError('Remove links, email addresses and phone numbers before submitting.', 400);
    }
    return { title, body };
}

export async function screenBlogDraft({ title, body }) {
    if (!isOpenAiConfigured()) return 'UNAVAILABLE';
    try {
        const response = await fetch('https://api.openai.com/v1/moderations', {
            method: 'POST',
            signal: AbortSignal.timeout(8_000),
            headers: {
                Authorization: 'Bearer ' + process.env.OPENAI_API_KEY.trim(),
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ model: 'omni-moderation-latest', input: title + '\n\n' + body }),
        });
        if (!response.ok) return 'UNAVAILABLE';
        const { results } = await response.json();
        const flagged = results?.[0]?.flagged;
        if (typeof flagged === 'boolean') return flagged ? 'FLAGGED' : 'CLEAR';
    } catch {
        // Automated screening is unavailable. Keep the story private for human review.
    }
    return 'UNAVAILABLE';
}
