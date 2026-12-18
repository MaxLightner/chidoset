import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import fs from 'node:fs';
import {verifiedLease,authorizedFamilies,materialPathAllowed} from '../supabase/functions/chido-kalite/access.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now=Date.now(),device=id(1),company=id(2);
const claim={version:1,issuedAt:now-1000,expiresAt:now+86400000,device,membership:{id:id(3),user:{id:id(4)},company_id:company,role:'branch',branch_id:id(5)}};
const algorithm={name:'ECDSA',hash:'SHA-256'};
const pair=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const verify=(bytes,sig)=>webcrypto.subtle.verify(algorithm,pair.publicKey,sig,bytes);
async function signed(obj,key=pair.privateKey){const bytes=Buffer.from(JSON.stringify(obj));const sig=await webcrypto.subtle.sign(algorithm,key,bytes);return {payload:bytes.toString('base64url'),signature:Buffer.from(sig).toString('base64url'),device};}
test('a real signature authorizes the existing device credential, not a client-generated key',async()=>{
 const good=await signed(claim);
 assert.deepEqual(await verifiedLease(good,verify,now),claim);
 assert.equal(await verifiedLease({...good,device:id(99)},verify,now),null);
 assert.equal(await verifiedLease({...good,payload:Buffer.from(JSON.stringify({...claim,membership:{...claim.membership,company_id:id(99)}})).toString('base64url')},verify,now),null);
 const other=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 assert.equal(await verifiedLease(await signed(claim,other.privateKey),verify,now),null);
 assert.equal(await verifiedLease(await signed({...claim,expiresAt:now-1}),verify,now),null);
 assert.equal(await verifiedLease(await signed({...claim,expiresAt:now+31*86400000}),verify,now),null);
});
test('only global, assigned and same-company families and exact registered asset paths are eligible',()=>{
 const shared=(code,shown=false)=>({id:code,code,scope:'shared',show_all_companies:shown,palette_path:'materials/'+code+'/palette.jpg',material_swatches:[{active:true,albedo_path:'materials/'+code+'/001.jpg'},{active:false,albedo_path:'materials/'+code+'/deleted.jpg'}]});
 const rows=[shared('global',true),shared('assigned'),shared('private-shared'),{...shared('own'),scope:'company',owner_company_id:company},{...shared('other'),scope:'company',owner_company_id:id(9)},{...shared('inactive',true),active:false}];
 const result=authorizedFamilies(rows,[{family_id:'assigned'}],company);
 assert.deepEqual(result.map(f=>f.code),['global','assigned','own']);
 for(const path of ['materials/global/palette.jpg','materials/assigned/001.jpg','materials/own/001.jpg'])assert.equal(materialPathAllowed(result,path),true);
 for(const path of ['materials/private-shared/001.jpg','materials/other/001.jpg','materials/global/deleted.jpg','models/model.glb','materials/global/../private-shared/001.jpg'])assert.equal(materialPathAllowed(result,path),false);
});
test('browser uses existing valid device lease for catalog and signing without getSession',()=>{
 const cloud=fs.readFileSync(new URL('../chido-cloud.js',import.meta.url),'utf8');
 assert.match(cloud,/const \[familyRows,links\]=lease\?await kaliteLeaseRequest\(lease,'catalog'\)/);
 assert.match(cloud,/const data=lease\?await kaliteLeaseRequest\(lease,'asset',\{path\}\)/);
 assert.match(cloud,/record\.grant\.payload/);assert.match(cloud,/record\.grant\.signature/);
 assert.doesNotMatch(cloud,/publicKey:record\.grant\.publicKey/);
});
