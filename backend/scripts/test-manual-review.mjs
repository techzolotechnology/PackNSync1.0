// Run only against the disposable PostgreSQL database used by integration CI.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import 'express-async-errors';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import sharp from 'sharp';

const url = new URL(process.env.INSPECTION_TEST_DATABASE_URL);
assert.equal(url.protocol, 'postgresql:');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/inspection_test');
assert.equal(url.search, '');
Object.assign(process.env, {
    DATABASE_URL: url.href, DIRECT_URL: url.href, JWT_SECRET: randomUUID(),
    CLOUDINARY_CLOUD_NAME: 'fixture', CLOUDINARY_API_KEY: 'fixture', CLOUDINARY_API_SECRET: 'fixture',
    NODE_ENV: 'test', ADMIN_MFA_REQUIRED: 'true',
});
const { prisma: db } = await import('../src/utils/prisma.js');
const { cloudinary } = await import('../src/utils/cloudinary.js');
const { verificationRouter } = await import('../src/routes/verification.routes.js');
const { adminRouter } = await import('../src/routes/admin.routes.js');
const { expirePendingVerificationDocuments } = await import('../src/utils/verificationRetention.js');
const { errorHandler } = await import('../src/middleware/error.middleware.js');
const images = new Map();
cloudinary.uploader.upload_stream = (options, callback) => ({
    end: (bytes) => {
        void (async () => {
            assert.equal(options.type, 'authenticated');
            const id = randomUUID();
            assert.equal((await sharp(bytes).metadata()).format, 'jpeg');
            images.set(id, Buffer.from(bytes));
            callback(null, { public_id: id });
        })().catch(callback);
    },
});
cloudinary.uploader.destroy = async (id, options) => {
    assert.equal(options.type, 'authenticated');
    return { result: images.delete(id) ? 'ok' : 'not found' };
};
cloudinary.utils.private_download_url = id => id;
globalThis.fetch = async id => {
    assert(images.has(id));
    return new Response(images.get(id));
};

const app = express();
app.use(express.json());
app.use('/verify', verificationRouter);
app.use('/admin', adminRouter);
app.use(errorHandler);
const ids = [];
const create = async role => {
    const user = await db.user.create({ data: { name: 'Synthetic review test', role, totpEnabled: role === 'ADMIN' } });
    ids.push(user.id);
    return { id: user.id, token: jwt.sign({ sub: user.id, mfaAt: Date.now() }, process.env.JWT_SECRET) };
};
try {
    assert.equal(await db.verification.count(), 0, 'Run in an empty, isolated review database');
    const owner = await create('USER');
    const reviewer = await create('ADMIN');
    const photo = await sharp({ create: { width: 80, height: 60, channels: 3, background: 'blue' } }).png().toBuffer();
    const upload = type => {
        const req = request(app).post('/verify/submit').auth(owner.token, { type: 'bearer' })
            .field('documentType', type).field('consent', 'true');
        if (type.startsWith('AADHAAR_')) req.field('redactionMasks', JSON.stringify([
            { x: 0.1, y: 0.2, width: 0.4, height: 0.04 },
            { x: 0.6, y: 0.4, width: 0.2, height: 0.2 },
        ]));
        return req.attach('document', photo, 'fixture.png');
    };
    const decide = (id, decision) => request(app).put('/admin/verifications/' + id + '/' + decision)
        .auth(reviewer.token, { type: 'bearer' }).send({}).expect(200);
    const status = async () => (await request(app).get('/verify/status').auth(owner.token, { type: 'bearer' }).expect(200)).body.data;
    const verificationCountBeforeBadUploads = await db.verification.count();
    const unsupportedDocument = await request(app).post('/verify/submit').auth(owner.token, { type: 'bearer' })
        .field('documentType', 'PAN_FRONT').field('consent', 'true')
        .attach('document', Buffer.from('%PDF-1.7 synthetic fixture'), { filename: 'fixture.pdf', contentType: 'application/pdf' });
    assert.equal(unsupportedDocument.status, 400, 'Unsupported document MIME type must return 400.');
    const largeDocument = await request(app).post('/verify/submit').auth(owner.token, { type: 'bearer' })
        .field('documentType', 'PAN_FRONT').field('consent', 'true')
        .attach('document', Buffer.alloc(6 * 1024 * 1024 + 1, 65), { filename: 'oversize.jpg', contentType: 'image/jpeg' });
    assert.equal(largeDocument.status, 400, 'Oversized identity document must return 400.');
    const largeRc = await request(app).post('/verify/rc/upload').auth(owner.token, { type: 'bearer' })
        .field('licensePlate', 'SYNTHETIC-TEST').field('consent', 'true')
        .attach('rcImage', Buffer.alloc(8 * 1024 * 1024 + 1, 65), { filename: 'oversize-rc.jpg', contentType: 'image/jpeg' });
    assert.equal(largeRc.status, 400, 'Oversized RC image must return 400.');
    assert.equal(images.size, 0, 'Rejected uploads must not reach private storage.');
    assert.equal(await db.verification.count(), verificationCountBeforeBadUploads, 'Rejected uploads must not create verification rows.');

    const attempts = await Promise.all([upload('PAN_BACK'), upload('PAN_BACK')]);
    assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409]);
    assert.equal(images.size, 1);
    assert.equal(await db.policyAcceptance.count({ where: { userId: owner.id } }), 1);
    const rejected = attempts.find(r => r.status === 201).body.data.id;
    await decide(rejected, 'reject');
    assert.equal(images.size, 0);
    assert.equal((await status()).hasRejectedKyc, true);

    const sides = ['AADHAAR_FRONT', 'AADHAAR_BACK', 'PAN_FRONT', 'PAN_BACK', 'DL_FRONT', 'DL_BACK'];
    for (const [index, type] of sides.entries()) {
        const { id } = (await upload(type).expect(201)).body.data;
        const path = '/admin/verification-documents/' + id;
        await request(app).get(path).auth(owner.token, { type: 'bearer' }).expect(403);
        await request(app).get(path).auth(reviewer.token, { type: 'bearer' }).expect(200);
        await decide(id, 'approve');
        await request(app).get(path).auth(reviewer.token, { type: 'bearer' }).expect(404);
        assert.equal(images.size, 0);
        const state = await status();
        assert.equal(state.isFullyVerified, index >= 3);
        assert.equal(state.isDriverVerified, index === 5);
        assert.equal(JSON.stringify(state).includes('cloudinary://'), false);
    }
    assert.equal(await db.adminAuditLog.count({ where: { adminId: reviewer.id, action: 'KYC_DOCUMENT_VIEW' } }), 6);
    const plate = 'QA' + Date.now();
    const vehicle = await db.vehicle.create({ data: {
        ownerId: owner.id, make: 'Test', model: 'Car', year: 2025, licensePlate: plate,
        seats: 4, fuelType: 'PETROL', transmission: 'MANUAL', images: ['a', 'b', 'c'],
    } });
    const rc = async () => (await request(app).post('/verify/rc/upload').auth(owner.token, { type: 'bearer' })
        .field('licensePlate', plate).field('consent', 'true').attach('rcImage', photo, 'fixture.png').expect(201)).body.data.verification.id;
    const expired = await rc();
    await db.verification.update({ where: { id: expired }, data: { createdAt: new Date(Date.now() - 31 * 86400000) } });
    await expirePendingVerificationDocuments();
    assert.equal((await db.verification.findUniqueOrThrow({ where: { id: expired } })).status, 'EXPIRED');
    assert.equal(images.size, 0);
    await decide(await rc(), 'approve');
    assert.equal((await db.vehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).isVerified, true);
    assert.equal(images.size, 0);
    assert.equal(await db.notification.count({ where: { userId: owner.id } }), 18);
    console.log('PASS PostgreSQL manual review, rejected file type/size, concurrent submission, driver requirements, RC expiry, audit and notifications');
} finally {
    await db.adminAuditLog.deleteMany({ where: { adminId: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
}
