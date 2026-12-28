import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
import express from 'express';
import 'express-async-errors';
import request from 'supertest';
const f=vi.hoisted(()=>({create:vi.fn(),trip:vi.fn()}));
vi.mock('../utils/prisma.js',()=>({prisma:{trip:{findUnique:f.trip}}}));
vi.mock('../middleware/auth.middleware.js',()=>({authenticate:(req,_res,next)=>{req.user={id:'synthetic-user'};next()}}));
vi.mock('stripe',()=>({default:class Stripe{paymentIntents={create:f.create}}}));
import {paymentRouter} from './payment.routes.js';
const app=express();app.use(express.json());app.use('/payments',paymentRouter);app.use((e,_req,res,_n)=>res.status(e.statusCode||500).json({message:e.message}));
beforeEach(()=>{vi.stubEnv('STRIPE_SECRET_KEY','synthetic-only');f.create.mockReset();f.trip.mockReset();f.create.mockResolvedValue({client_secret:'synthetic-client-secret'});});
afterEach(()=>vi.unstubAllEnvs());
describe('generic Stripe contribution request boundaries',()=>{
 it('rejects an unrelated trip before any provider call',async()=>{
   f.trip.mockResolvedValue({organizerId:'other',members:[]});
   expect((await request(app).post('/payments/create-intent').send({tripId:'synthetic',amount:100,currency:'inr'})).status).toBe(404);
   expect(f.create).not.toHaveBeenCalled();
 });
 it('validates currency and minor units before any provider call',async()=>{
  for(const body of [{amount:0.001,currency:'inr'},{amount:10,currency:'jpy'},{amount:true,currency:'inr'}])expect((await request(app).post('/payments/create-intent').send(body)).status).toBe(400);
  expect(f.create).not.toHaveBeenCalled();
 });
 it('retains a legitimate synthetic trip contribution',async()=>{
   f.trip.mockResolvedValue({organizerId:'synthetic-user',members:[]});
   expect((await request(app).post('/payments/create-intent').send({tripId:'synthetic',amount:100.25,currency:'INR'})).status).toBe(200);
   expect(f.create).toHaveBeenCalledWith(expect.objectContaining({amount:10025,currency:'inr'}));
 });
});
