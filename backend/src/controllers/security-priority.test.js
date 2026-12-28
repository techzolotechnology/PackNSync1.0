import { describe, expect, it, vi, afterEach } from 'vitest';
vi.mock('../utils/prisma.js',()=>({prisma:{premiumSubscription:{findUnique:vi.fn(async()=>null)},vehicle:{findUnique:vi.fn()},rentalListing:{findUnique:vi.fn()},rentalBooking:{findMany:vi.fn()}}}));
import { prisma } from '../utils/prisma.js';
import { getMe } from './auth.controller.js';
import { getVehicleById } from './vehicle.controller.js';
import { getListingById, getMyBookings } from './rental.controller.js';
import { publicListingView } from '../utils/vehicleView.js';
import { cashfreeMockEnabled } from '../utils/cashfree.js';
const response=()=>({json:vi.fn(),set:vi.fn()});
const syntheticVehicle={id:'fixture-vehicle',ownerId:'fixture-owner',type:'CAR',licensePlate:'SYNTHETIC-ONLY',rcUrl:'/private-fixture-reference'};
afterEach(()=>vi.unstubAllEnvs());
describe('local-only security regression expectations',()=>{
 it('does not expose MFA credential storage fields in profile response',async()=>{
  const res=response(); await getMe({user:{id:'fixture-admin',name:'Synthetic',totpEnabled:true,totpSecret:'synthetic-ciphertext',totpBackupCodes:['synthetic-hash'],totpLastStep:1}},res);
  const u=res.json.mock.calls[0][0].user; expect(u).not.toHaveProperty('totpSecret'); expect(u).not.toHaveProperty('totpBackupCodes'); expect(u).not.toHaveProperty('totpLastStep');
 });
 it('does not expose registration details to an unrelated signed-in account',async()=>{
  prisma.vehicle.findUnique.mockResolvedValue(syntheticVehicle); const res=response(); await getVehicleById({params:{id:'fixture-vehicle'},user:{id:'fixture-other',role:'USER'}},res);
  expect(res.json.mock.calls[0][0].data).not.toHaveProperty('rcUrl'); expect(res.json.mock.calls[0][0].data).not.toHaveProperty('licensePlate');
 });
 it('public rental detail omits private registration metadata',async()=>{
  prisma.rentalListing.findUnique.mockResolvedValue({id:'fixture-listing',vehicle:syntheticVehicle}); const res=response(); await getListingById({params:{id:'fixture-listing'}},res);
  expect(res.json.mock.calls[0][0].data.vehicle).not.toHaveProperty('rcUrl');
 });
 it('always disables payment simulation under production mode',()=>{
  vi.stubEnv('NODE_ENV','production');vi.stubEnv('CASHFREE_MOCK','true');expect(cashfreeMockEnabled()).toBe(false);
 });

 it('preserves the owner view for the existing host fleet flow',async()=>{
  const res=response();prisma.vehicle.findUnique.mockResolvedValue(syntheticVehicle);
  await getVehicleById({params:{id:'fixture-vehicle'},user:{id:'fixture-owner',role:'USER'}},res);
  expect(res.json.mock.calls[0][0].data.licensePlate).toBe('SYNTHETIC-ONLY');
 });
 it('sanitizes public suggestions and rental booking nested vehicle objects',async()=>{
  const listing={id:'fixture-listing',isActive:true,vehicle:syntheticVehicle};
  expect(publicListingView(listing).vehicle).not.toHaveProperty('licensePlate');
  prisma.rentalBooking.findMany.mockResolvedValue([{id:'fixture-booking',listing}]);
  const res=response();await getMyBookings({user:{id:'fixture-renter'}},res);
  expect(res.json.mock.calls[0][0].data[0].listing.vehicle).not.toHaveProperty('rcUrl');
 });
 it('keeps inactive rental details out of anonymous responses',async()=>{
  prisma.rentalListing.findUnique.mockResolvedValue({id:'fixture-listing',isActive:false,vehicle:syntheticVehicle});
  await expect(getListingById({params:{id:'fixture-listing'}},response())).rejects.toMatchObject({statusCode:404});
 });
});
