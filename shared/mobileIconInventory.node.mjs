import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';

// Exact retained artwork from the prior working code-18 release.
const hashes = {
 bike:'8c838a099f91d2c68b9de77d7d7a267d8609c729',
 bookings:'0a8dd9fe46d2019c9fba07de3413c6fd0ffe2825',
 car:'2c7022f35017821a9059d8f5a7cc0baa37fe9aed',
 gift:'4d53bdcfc1eebb3d1e6ffb6d63b282804f4f9d43',
 helicopter:'5e4d69a0e1e3510dd4e5b8e50014213f73b90037',
 home:'0742ec630c331590d5ed8043738fc386cb46e126',
 identity:'6681d92779ec9c3cec051691d6a22d23b17cebac',
 inspection:'b19c6943c5f0a252f2407199caddd7da98db45e9',
 map:'f34243ef08337e0d4baf558d08c2bf5299b52945',
 premium:'e86b3ea29dacb720d77798439ed5046ca4c879c1',
 scooter:'2da0c353b7c89812b5f3c9a9e41cb93442e1392b',
 trips:'d8b7f280889a5798037496638ea0e2dee2c1cd3d',
 wallet:'3ebadd9777476e66a4d3fbf7572e16b38868f897',
};
const read = (p)=>fs.readFileSync(new URL('../'+p,import.meta.url));
test('all thirteen original 3D assets retain exact Git blob fingerprints and are wired into shared icon art',()=>{
 const mapping=read('apps/mobile/src/components/iconArt.js').toString();
 for (const [name,hash] of Object.entries(hashes)){
  const data=read('apps/mobile/assets/icons-3d/'+name+'.png');
  assert.equal(createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex'),hash,name);
  assert(mapping.includes("'3d-"+name+"': require('../../assets/icons-3d/"+name+".png')"),name);
 }
});
test('both five-tab navigation bars retain original icon art and accessible labels',()=>{
 const customer=read('apps/mobile/src/components/BottomNav.js').toString();
 const host=read('apps/host-mobile/App.js').toString();
 for(const [source,labels,icons] of [[customer,['Home','Trips','Rent','Bookings','Wallet'],['home','trips','car','bookings','wallet']],[host,['Home','Fleet','Bookings','Calendar','Earnings'],['home','car','trips','bookings','wallet']]]){
  labels.forEach((label,i)=>assert(source.includes("label: '"+label+"', icon: '3d-"+icons[i]+"'"),label));
 }
 assert(customer.includes('<IconArt name={tab.icon}'));
 assert(host.includes('<Icon name={item.icon}'));
 assert(read('apps/host-mobile/src/ui.js').toString().includes('if (hasIconArt(name)) return <IconArt'));
});
