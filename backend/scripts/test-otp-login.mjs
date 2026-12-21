// Run only against the disposable PostgreSQL database used by integration CI.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import 'express-async-errors';
import request from 'supertest';

const url = new URL(process.env.INSPECTION_TEST_DATABASE_URL);
assert.equal(url.protocol, 'postgresql:');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/inspection_test');
assert.equal(url.search, '');
Object.assign(process.env, {
    DATABASE_URL: url.href,
    DIRECT_URL: url.href,
    JWT_SECRET: randomUUID(),
    JWT_REFRESH_SECRET: randomUUID(),
    NODE_ENV: 'test',
    OTP_CONSOLE_FALLBACK: 'true',
});

const originalLog = console.log;
let issuedOtp = null;
console.log = (...args) => {
    const match = args.map(String).join(' ').match(/^\[DEV OTP\] Code:\s*(\d{6})$/);
    if (match) issuedOtp = match[1];
};

const { prisma: db } = await import('../src/utils/prisma.js');
const { authRouter } = await import('../src/routes/auth.routes.js');
const { errorHandler } = await import('../src/middleware/error.middleware.js');
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/auth', authRouter);
app.use(errorHandler);
const testUsers = [];

try {
    for (const client of ['customer', 'host']) {
        const email = `phase1-${client}-${randomUUID()}@example.com`;
        issuedOtp = null;
        const requested = await request(app).post('/auth/request-otp')
            .send({ contact: email, name: 'Synthetic OTP QA', isRegister: true }).expect(200);
        assert.equal(requested.body.channel, 'console');
        assert.match(issuedOtp || '', /^\d{6}$/);

        const user = await db.user.findUniqueOrThrow({ where: { email } });
        testUsers.push(user.id);
        assert.notEqual(user.otpCode, issuedOtp, 'OTP must be stored as a hash, not plaintext.');

        const verified = await request(app).post('/auth/verify-otp')
            .send({ contact: email, otpCode: issuedOtp, client }).expect(200);
        assert.equal(verified.body.user.email, email);
        assert(verified.body.accessToken);
        assert(verified.body.refreshToken);
        const afterLogin = await db.user.findUniqueOrThrow({ where: { id: user.id } });
        assert.equal(afterLogin.otpCode, null);
        assert.equal(afterLogin[client === 'host' ? 'hostRefreshToken' : 'refreshToken'], verified.body.refreshToken);
        assert.equal(afterLogin[client === 'host' ? 'refreshToken' : 'hostRefreshToken'], null);

        await request(app).post('/auth/verify-otp')
            .send({ contact: email, otpCode: issuedOtp, client }).expect(401);

        const refreshed = await request(app).post('/auth/refresh')
            .send({ refreshToken: verified.body.refreshToken, client }).expect(200);
        assert.notEqual(refreshed.body.refreshToken, verified.body.refreshToken);
        const afterRefresh = await db.user.findUniqueOrThrow({ where: { id: user.id } });
        assert.equal(afterRefresh[client === 'host' ? 'hostRefreshToken' : 'refreshToken'], refreshed.body.refreshToken);

        await request(app).post('/auth/logout')
            .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
            .send({ client }).expect(200);
        const afterLogout = await db.user.findUniqueOrThrow({ where: { id: user.id } });
        assert.equal(afterLogout[client === 'host' ? 'hostRefreshToken' : 'refreshToken'], null);
    }
    originalLog('PASS synthetic customer/host OTP registration, one-time use, token separation, refresh and logout');
} finally {
    console.log = originalLog;
    if (testUsers.length) await db.user.deleteMany({ where: { id: { in: testUsers } } });
    await db.$disconnect();
}
