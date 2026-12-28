import { describe, expect, it, vi, afterEach } from 'vitest';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import jwt from 'jsonwebtoken';
const f=vi.hoisted(()=>({findUnique:vi.fn(),trip:vi.fn()}));
vi.mock('../utils/prisma.js',()=>({prisma:{user:{findUnique:f.findUnique},trip:{findUnique:f.trip}}}));
import { registerSocketHandlers, evictTripUser, evictTripRoom, disconnectUserSockets } from './index.js';
const secret='synthetic-socket-test-secret';const servers=[],clients=[];
async function setup(){
    vi.stubEnv('JWT_SECRET',secret);
    f.findUnique.mockImplementation(async({where})=>({id:where.id,isBanned:false}));
    f.trip.mockResolvedValue({organizerId:'owner',members:[{id:'synthetic-member'}]});
    const http=createServer();const io=new Server(http);registerSocketHandlers(io);
    await new Promise(r=>http.listen(0,'127.0.0.1',r));servers.push(io);
    return {io,url:'http://127.0.0.1:'+http.address().port};
}
async function client(url,id,seconds=60){
    const c=connect(url,{auth:{token:jwt.sign({sub:id},secret,{expiresIn:seconds})},transports:['websocket'],forceNew:true,reconnection:false});
    clients.push(c);await new Promise((r,j)=>{c.once('connect',r);c.once('connect_error',j)});return c;
}
afterEach(async()=>{for(const c of clients.splice(0))c.disconnect();for(const io of servers.splice(0))await io.close();vi.unstubAllEnvs();});
describe('realtime session and room access',()=>{
    it('removes a member from the current room immediately and closes a deleted room',async()=>{
        const {io,url}=await setup();const user=await client(url,'member');
        const joined=new Promise(r=>user.once('trip_presence',r));user.emit('join_trip_room','fixture-trip');await joined;
        expect(io.sockets.adapter.rooms.get('trip:fixture-trip')?.has(user.id)).toBe(true);
        evictTripUser(io,'fixture-trip','member');
        expect(io.sockets.adapter.rooms.get('trip:fixture-trip')?.has(user.id)||false).toBe(false);
        const owner=await client(url,'owner');const again=new Promise(r=>owner.once('trip_presence',r));owner.emit('join_trip_room','fixture-trip');await again;
        evictTripRoom(io,'fixture-trip');expect(io.sockets.adapter.rooms.has('trip:fixture-trip')).toBe(false);
    });
    it('disconnects account sockets after revocation',async()=>{
        const {io,url}=await setup();const c=await client(url,'member');
        const ended=new Promise(r=>c.once('disconnect',r));disconnectUserSockets(io,'member');expect(await ended).toBe('io server disconnect');
    });
    it('expires an established socket at the signed access token boundary',async()=>{
        const {url}=await setup();const c=await client(url,'member',2);
        const ended=new Promise(r=>c.once('disconnect',r));expect(await ended).toBe('io server disconnect');
    },6000);
});
