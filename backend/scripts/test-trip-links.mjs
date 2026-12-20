import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import 'express-async-errors';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import worker from '../../cloudflare/share-links/src/index.js';
import { readAppLink } from '../../apps/mobile/src/deepLinks.mjs';

const url = new URL(process.env.INSPECTION_TEST_DATABASE_URL);
assert.equal(url.protocol, 'postgresql:');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/inspection_test');
assert.equal(url.search, '');
const web = 'https://pickandsync.com';
const go = 'https://go.pickandsync.com';
Object.assign(process.env, {
    DATABASE_URL: url.href, DIRECT_URL: url.href, JWT_SECRET: randomUUID(),
    SHARE_BASE_URL: go, FRONTEND_URL: web, NODE_ENV: 'test',
});
const { prisma: db } = await import('../src/utils/prisma.js');
const { tripRouter } = await import('../src/routes/trip.routes.js');
const { rentalRouter } = await import('../src/routes/rental.routes.js');
const app = express();
app.use(express.json());
app.use('/trips', tripRouter);
app.use('/rentals', rentalRouter);
app.use((err, req, res, next) => res.sendStatus(err.statusCode || 500));
const owner = await db.user.create({ data: { name: 'Synthetic organizer' } });
try {
    const trip = await db.trip.create({ data: {
        title: 'Fixture', destination: 'Test', startDate: new Date(), endDate: new Date(Date.now() + 86400000),
        organizerId: owner.id, isPublic: false,
    } });
    const vehicle = await db.vehicle.create({ data: {
        ownerId: owner.id, make: 'Synthetic', model: 'Test car', year: 2024, type: 'CAR',
        licensePlate: 'TEST-' + randomUUID().slice(0, 8), seats: 5, fuelType: 'Petrol',
        transmission: 'Manual', images: [], rcUrl: '/private/rc-fixture', isVerified: true,
    } });
    const listing = await db.rentalListing.create({ data: {
        vehicleId: vehicle.id, hostId: owner.id, pricePerDay: 1000, location: 'Test city',
        availableFrom: new Date(Date.now() - 86400000), availableTo: new Date(Date.now() + 30 * 86400000),
    } });
    const publicListings = await request(app).get('/rentals/listings').expect(200);
    const publicListing = publicListings.body.data.find((row) => row.id === listing.id);
    assert(publicListing, 'An active synthetic rental listing should appear publicly.');
    for (const secret of ['id', 'ownerId', 'licensePlate', 'rcUrl', 'isVerified']) {
        assert(!Object.hasOwn(publicListing.vehicle, secret), `Public listing exposed vehicle.${secret}`);
    }
    const publicDetail = await request(app).get('/rentals/listings/' + listing.id).expect(200);
    for (const secret of ['id', 'ownerId', 'licensePlate', 'rcUrl', 'isVerified']) {
        assert(!Object.hasOwn(publicDetail.body.data.vehicle, secret), `Public detail exposed vehicle.${secret}`);
    }
    await db.rentalListing.update({ where: { id: listing.id }, data: { isActive: false } });
    await request(app).get('/rentals/listings/' + listing.id).expect(404);
    await db.rentalListing.update({ where: { id: listing.id }, data: { isActive: true } });
    const path = '/trips/' + trip.id;
    for (const attackId of ['1 OR 1=1', "' OR '1'='1", 'not-a-uuid', '00000000-0000-0000-0000-00000000000g']) {
        await request(app).get('/trips/' + encodeURIComponent(attackId)).expect(404);
    }
    const publicTrip = await db.trip.create({ data: {
        title: 'Safe group weekend', destination: 'Jaipur', startDate: new Date(),
        endDate: new Date(Date.now() + 86400000), organizerId: owner.id, isPublic: true,
    } });
    const injectionSearch = await request(app).get('/trips').query({ search: "' OR 1=1 --" }).expect(200);
    assert.equal(injectionSearch.body.pagination.total, 0);
    assert(!injectionSearch.body.data.some((row) => row.id === publicTrip.id));
    const invite = async regenerate => (await request(app).post(path + '/invite')
        .auth(jwt.sign({ sub: owner.id }, process.env.JWT_SECRET), { type: 'bearer' })
        .send({ regenerate }).expect(200)).body.data;
    await request(app).get(path).expect(404);
    const links = await invite(false);
    assert.equal(links.shareUrl, web + path + '?invite=' + links.code);
    assert.equal(readAppLink(links.shareUrl), null);
    const parsed = readAppLink(links.appShareUrl);
    assert.deepEqual(parsed, { tripId: trip.id, screen: 'Trips', inviteCode: links.code });
    const open = () => request(app).get('/trips/' + parsed.tripId).query({ invite: parsed.inviteCode });
    assert.equal((await open().expect(200)).body.data.viaInvite, true);
    const redirect = async agent => {
        const result = await worker.fetch(new Request(links.appShareUrl, { headers: { 'user-agent': agent } }), {}, {});
        assert.equal(result.status, 302);
        return result.headers.get('location');
    };
    assert.equal(await redirect('Mozilla/5.0'), links.shareUrl);
    const intent = await redirect('Mozilla/5.0 (Android)');
    assert(intent.includes('package=com.packandsync.app;'));
    assert(intent.includes('S.browser_fallback_url=' + encodeURIComponent(links.shareUrl)));
    const replacement = await invite(true);
    await open().expect(404);
    await request(app).get(path).query({ invite: replacement.code }).expect(200);
    console.log('PASS private vehicle redaction, inactive listing concealment, SQL-style search and ID tampering, and trip link routing');
} finally {
    await db.user.delete({ where: { id: owner.id } });
    await db.$disconnect();
}
