import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';

const ISSUER = 'pickandsync-api';
const AUDIENCE = 'uber-oauth-callback';

export function createUberOAuthState(userId, secret = process.env.JWT_SECRET) {
    if (typeof userId !== 'string' || !userId || typeof secret !== 'string' || secret.length < 32) {
        throw new Error('Uber OAuth state signing is not configured.');
    }

    return jwt.sign({
        purpose: 'uber-oauth',
        nonce: randomBytes(32).toString('base64url'),
    }, secret, {
        subject: userId,
        issuer: ISSUER,
        audience: AUDIENCE,
        expiresIn: '10m',
    });
}

export function verifyUberOAuthState(state, secret = process.env.JWT_SECRET) {
    if (typeof state !== 'string' || typeof secret !== 'string' || secret.length < 32) {
        throw new Error('Invalid Uber OAuth state.');
    }

    const claims = jwt.verify(state, secret, { issuer: ISSUER, audience: AUDIENCE });
    if (typeof claims !== 'object' || claims.purpose !== 'uber-oauth' || typeof claims.sub !== 'string' || !claims.sub || typeof claims.nonce !== 'string') {
        throw new Error('Invalid Uber OAuth state.');
    }

    return { userId: claims.sub };
}
