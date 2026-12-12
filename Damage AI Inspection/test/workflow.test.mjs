import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspectionWorkflow } from '../workflow.js';
const actor = id => ({ id, role: id === 'admin' ? 'ADMIN' : 'USER' });
function setup() {
  let record = null; const events = []; const photos = []; const reports = [];
  const booking = { id: 'b', status: 'PAID', renterId: 'renter', listing: { hostId: 'host', host: { id: 'host', name: 'Host' }, vehicle: { id: 'car', make: 'Example', model: 'Car', type: 'CAR', rcUrl: 'private' } }, renter: { id: 'renter', name: 'Renter' } };
  const earning = { status: 'PENDING', note: null };
  let queue = Promise.resolve();
  const db = {
    $queryRaw: async () => [],
    rentalBooking: { findUnique: async ({where}) => where.id === 'b' ? structuredClone(booking) : null },
    rentalInspection: {
      findUnique: async () => record ? { ...structuredClone(record), events: structuredClone(events) } : null,
      create: async ({data}) => { record = { id: 'inspection', version: 1, ...structuredClone(data) }; return structuredClone(record); },
      update: async ({data}) => { record = { ...record, ...structuredClone(data), version: data.version ? record.version+1 : record.version }; return structuredClone(record); },
      findMany: async () => [],
    },
    inspectionImage: { createMany: async ({data}) => photos.push(...data), findFirst: async ({where}) => photos.find(image => image.id === where.id && where.inspection.bookingId === 'b') || null },
    inspectionEvent: { create: async ({data}) => events.push({ id: String(events.length), ...data }) },
    hostEarning: { updateMany: async ({where,data}) => {
      if (earning.status !== where.status || (where.note && !earning.note?.startsWith(where.note.startsWith))) return {count:0};
      Object.assign(earning,data); return {count:1};
    } },
    report: {
      create: async ({data}) => { const report = {id: `report-${reports.length}`, ...data}; reports.push(report); return report; },
      findUnique: async ({where}) => reports.find(report => report.id === where.id),
      update: async ({where,data}) => Object.assign(reports.find(report => report.id === where.id),data),
      count: async () => reports.filter(report => ['OPEN','IN_REVIEW'].includes(report.status)).length,
    },
    reportMessage: { create: async () => ({}) },
    $transaction: async callback => {
      const run = queue.then(() => callback(db)); queue = run.catch(() => {}); return run;
    },
  };
  const prepareEvidence = async input => input.map((image,index) => ({ original: Buffer.from('test'), display: Buffer.from('test'), metadata: {
    id: `image-${image.angle}-${image.sha || 'a'}`, angle: image.angle, sha256: image.sha || `hash-${index}`, condition: image.condition || 'no_visible_damage', damages: image.damages || [],
    descriptor: Buffer.alloc(96**2, 100).toString('base64'), quality: { warnings: ['blur_or_low_texture'] }, aspectRatio: 1,
  } }));
  const service = createInspectionWorkflow({db,prepareEvidence});
  const payload = { consent: true, images: ['front','rear','left','right','windshield','interior'].map(angle => ({angle})), odometer: 100, fuelPercent: 80 };
  async function submitParty(stage, id, reading = stage === 'checkin' ? 100 : 150) {
    return service.submit('b', stage, { ...payload, odometer: reading }, actor(id));
  }
  async function confirmParty(stage, owner, confirmer) {
    return service.confirm('b', { stage, submittedBy: owner }, actor(confirmer));
  }
  async function completed() {
    for (const stage of ['checkin', 'checkout']) {
      await submitParty(stage, 'renter');
      await submitParty(stage, 'host');
      await confirmParty(stage, 'renter', 'host');
      await confirmParty(stage, 'host', 'renter');
    }
  }
  function seedLegacy() {
    record = {
      id: 'inspection', bookingId: 'b', vehicleId: 'car', version: 3, reviewStatus: 'AWAITING_REVIEW',
      checkin: { submittedBy: 'renter', odometer: 100, fuelPercent: 80, images: [], damages: [] },
      checkout: { submittedBy: 'renter', odometer: 150, fuelPercent: 75, images: [], damages: [] },
      confirmations: { checkin: { renter: { at: 'old' } }, checkout: { renter: { at: 'old' } } },
      partySnapshots: {}, partyConfirmations: {},
    };
  }
  return {service,payload,completed,booking,earning,events,reports,photos,submitParty,confirmParty,seedLegacy};
}
test('unauthorized and unknown booking access fails', async () => {
  const {service} = setup();
  await assert.rejects(service.getReport('b',actor('stranger')), {statusCode:403});
  await assert.rejects(service.getReport('unknown',actor('renter')), {statusCode:404});
});
test('consent, paid status and valid numeric readings are mandatory', async () => {
  const {service,payload,booking} = setup();
  await assert.rejects(service.submit('b','checkin',{...payload,consent:false},actor('renter')), {statusCode:400});
  await assert.rejects(service.submit('b','checkin',{...payload,odometer:NaN},actor('renter')), {statusCode:400});
  await assert.rejects(service.submit('b','checkin',{...payload,fuelPercent:101},actor('renter')), {statusCode:400});
  booking.status = 'CANCELLED';
  await assert.rejects(service.submit('b','checkin',payload,actor('renter')), {statusCode:409});
});
test('return without pickup and reduced odometer fail', async () => {
  const {service,payload} = setup();
  await assert.rejects(service.submit('b','checkout',payload,actor('renter')), {statusCode:409});
  await service.submit('b','checkin',payload,actor('renter'));
  await assert.rejects(service.submit('b','checkout',{...payload,odometer:90},actor('renter')), {statusCode:400});
});
test('host and renter submit independent evidence and each needs their own pickup before return', async () => {
  const {service,payload,photos,submitParty} = setup();
  await assert.rejects(submitParty('checkout','host'), {statusCode:409});
  const renterPickup = await submitParty('checkin','renter');
  const hostPickup = await submitParty('checkin','host');
  assert.ok(renterPickup.partySnapshots.checkin.renter);
  assert.ok(hostPickup.partySnapshots.checkin.host);
  assert.equal(photos.filter(image => image.stage === 'checkin').length, 12);
  await submitParty('checkout','renter');
  const report = await submitParty('checkout','host');
  assert.equal(Object.keys(report.partySnapshots.checkout).length,2);
  assert.equal(photos.every(image => ['renter','host'].includes(image.submittedBy)),true);
});
test('a party cannot confirm its own evidence and confirmation is tied to a submitted report', async () => {
  const {service,payload,confirmParty} = setup();
  await service.submit('b','checkin',payload,actor('renter'));
  await assert.rejects(confirmParty('checkin','renter','renter'), {statusCode:409});
  await assert.rejects(service.confirm('b',{stage:'checkin',submittedBy:'unknown'},actor('host')), {statusCode:409});
  await service.submit('b','checkin',payload,actor('host'));
  const report = await confirmParty('checkin','host','renter');
  assert.ok(report.partyConfirmations.checkin.host.renter);
});
test('concurrent identical retries create one snapshot and six photos', async () => {
  const {service,payload,photos,events} = setup();
  await Promise.all([service.submit('b','checkin',payload,actor('renter')),service.submit('b','checkin',payload,actor('renter'))]);
  assert.equal(photos.length,6); assert.equal(events.length,1);
  await assert.rejects(service.submit('b','checkin',{...payload,odometer:101},actor('renter')), {statusCode:409});
});
test('snapshot metadata does not leak pixel descriptor or vehicle RC URL', async () => {
  const {service,payload} = setup();
  const report = await service.submit('b','checkin',payload,actor('renter'));
  assert.equal(report.checkin.images[0].descriptor,undefined);
  assert.equal(report.vehicle.rcUrl,undefined);
  assert.match(report.checkin.images[0].url,/inspection\/images/);
});
test('legacy single-party evidence remains readable when host begins recording', async () => {
  const {service,submitParty,seedLegacy} = setup();
  seedLegacy();
  const before = await service.getReport('b',actor('host'));
  assert.equal(before.partySnapshots.checkin.renter.odometer,100);
  assert.equal(before.partySnapshots.checkout.renter.odometer,150);
  await submitParty('checkin','host');
  const report = await submitParty('checkout','host');
  assert.equal(report.partySnapshots.checkin.renter.odometer,100);
  assert.equal(report.partySnapshots.checkout.renter.odometer,150);
  assert.equal(report.partySnapshots.checkin.host.odometer,100);
  assert.equal(report.partySnapshots.checkout.host.odometer,150);
});
test('photo ownership is checked before reading evidence', async () => {
  const {service,payload,photos} = setup();
  await service.submit('b','checkin',payload,actor('renter'));
  assert.equal((await service.getImage('b',photos[0].id,actor('renter'))).sha256,photos[0].sha256);
  await assert.rejects(service.getImage('b',photos[0].id,actor('stranger')), {statusCode:403});
  await assert.rejects(service.getImage('b','wrong',actor('renter')), {statusCode:404});
});
test('admin cannot submit or sign as a party', async () => {
  const {service,payload} = setup();
  await assert.rejects(service.submit('b','checkin',payload,actor('admin')), {statusCode:403});
  await service.submit('b','checkin',payload,actor('renter'));
  await assert.rejects(service.confirm('b',{stage:'checkin'},actor('admin')), {statusCode:403});
});
test('pass needs completed evidence and both-party signoff', async () => {
  const {service,payload} = setup();
  await service.submit('b','checkin',payload,actor('renter'));
  await service.submit('b','checkout',payload,actor('renter'));
  await assert.rejects(service.review('b',{decision:'PASSED',expectedVersion:4,reason:'Photos have been reviewed'},actor('admin')), {statusCode:409});
});
test('admin pass requires both parties at both stages and cross-confirmation per submission', async () => {
  const {service,payload,submitParty,confirmParty} = setup();
  await submitParty('checkin','renter'); await submitParty('checkin','host');
  await submitParty('checkout','renter'); await submitParty('checkout','host');
  await confirmParty('checkin','renter','host'); await confirmParty('checkin','host','renter');
  await confirmParty('checkout','renter','host');
  let report = await service.getReport('b',actor('admin'));
  await assert.rejects(service.review('b',{decision:'PASSED',expectedVersion:report.version,reason:'Evidence needs both return acknowledgements'},actor('admin')), {statusCode:409});
  await confirmParty('checkout','host','renter');
  report = await service.getReport('b',actor('admin'));
  const passed = await service.review('b',{decision:'PASSED',expectedVersion:report.version,reason:'Both parties submitted and acknowledged every stage'},actor('admin'));
  assert.equal(passed.reviewStatus,'PASSED');
});
test('review pass clears only inspection hold and records audit without charging', async () => {
  const {service,completed,earning,events} = setup();
  await completed(); assert.equal(earning.status,'ON_HOLD');
  const report = await service.review('b',{decision:'PASSED',expectedVersion:8,reason:'Reviewed both photo sets and both confirmations'},actor('admin'));
  assert.equal(report.review.status,'PASSED'); assert.equal(earning.status,'PENDING');
  assert.equal(events.at(-1).action,'REVIEW'); assert.equal(report.claim,null);
});
test('unrelated booking dispute prevents unholding a passed inspection', async () => {
  const {service,completed,reports,earning} = setup(); await completed();
  reports.push({id:'unrelated',status:'OPEN'});
  await service.review('b',{decision:'PASSED',expectedVersion:8,reason:'Reviewed photo evidence, unrelated issue remains'},actor('admin'));
  assert.equal(earning.status,'ON_HOLD');
});
test('damage quote is recorded, not charged; subsequent dispute stays open', async () => {
  const {service,completed,earning,reports} = setup(); await completed();
  const report = await service.review('b',{decision:'DAMAGE_CONFIRMED',expectedVersion:8,reason:'Return photo has a visible new mark',quote:{total:1234.56,currency:'INR',workshop:'Test Workshop',reference:'Q-1'}},actor('admin'));
  assert.equal(report.review.quote.total,1234.56); assert.equal(earning.status,'ON_HOLD'); assert.equal(reports.length,1);
  const disputed = await service.dispute('b',{reason:'I disagree with the reported return mark'},actor('renter'));
  assert.equal(disputed.reviewStatus,'DISPUTED'); assert.equal(disputed.reportId,report.reportId);
});
test('invalid quotes, self-review and non-admin review are rejected', async () => {
  const {service,completed} = setup(); await completed();
  await assert.rejects(service.review('b',{decision:'DAMAGE_CONFIRMED',expectedVersion:4,reason:'Damage noted in photos',quote:{total:Infinity}},actor('admin')), {statusCode:400});
  await assert.rejects(service.review('b',{decision:'PASSED',expectedVersion:4,reason:'Photos reviewed'},actor('host')), {statusCode:403});
  await assert.rejects(service.review('b',{decision:'PASSED',expectedVersion:4,reason:'Photos reviewed'}, {id:'host',role:'ADMIN'}), {statusCode:403});
});
test('stale admin review cannot overwrite a newer customer dispute', async () => {
  const {service,completed} = setup(); await completed();
  await service.dispute('b',{reason:'The return finding needs further investigation'},actor('renter'));
  await assert.rejects(service.review('b',{decision:'PASSED',expectedVersion:4,reason:'Reviewed an older photo report'},actor('admin')),{statusCode:409});
  assert.equal((await service.getReport('b',actor('admin'))).reviewStatus,'DISPUTED');
});
