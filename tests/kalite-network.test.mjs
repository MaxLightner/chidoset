import test from 'node:test';
import assert from 'node:assert/strict';
import {createKaliteTransport} from '../kalite-network.js';
const session={access_token:'old-token',refresh_token:'refresh-token',user:{id:'user-1'}};
const response=(status,data)=>new Response(JSON.stringify(data),{status});
test('current session makes direct no-store read without rechecking or renewing auth',async()=>{
 let checks=0,renewals=0;
 const client=createKaliteTransport({baseUrl:'https://example.test',apiKey:'public',storedSession:()=>session,getSession:async()=>{checks++;},refreshSession:async()=>{renewals++;},fetchImpl:async(url,opts)=>{assert.equal(url,'https://example.test/rest/v1/material_families');assert.equal(opts.headers.Authorization,'Bearer old-token');assert.equal(opts.cache,'no-store');return response(200,[{name:'Abtin'}]);}});
 assert.deepEqual(await client.json('/rest/v1/material_families',{userId:'user-1'}),[{name:'Abtin'}]);assert.equal(checks,0);assert.equal(renewals,0);
});
test('concurrent 401s share one refresh, each retries with the new bearer',async()=>{
 let active=session,renewals=0;
 const client=createKaliteTransport({baseUrl:'https://example.test',apiKey:'public',storedSession:()=>active,getSession:async()=>{throw Error('unexpected session gate')},refreshSession:async()=>{renewals++;await new Promise(r=>setTimeout(r,10));active={...session,access_token:'new-token'};return {data:{session:active}};},fetchImpl:async(url,opts)=>opts.headers.Authorization==='Bearer old-token'?response(401,{message:'expired'}):response(200,[])});
 await Promise.all([client.json('/rest/v1/material_families',{userId:'user-1'}),client.json('/rest/v1/company_materials',{userId:'user-1'})]);assert.equal(renewals,1);
});
test('403 includes exact server error, without refreshing or sending for another user',async()=>{
 let calls=0,renewals=0;
 const client=createKaliteTransport({baseUrl:'https://example.test',apiKey:'public',storedSession:()=>session,getSession:async()=>{},refreshSession:async()=>{renewals++;},fetchImpl:async()=>{calls++;return response(403,{message:'permission denied'});}});
 await assert.rejects(client.json('/rest/v1/material_families',{userId:'user-1'}),/HTTP 403.*permission denied/);
 await assert.rejects(client.json('/rest/v1/material_families',{userId:'another-user'}),/حساب فعال/);assert.equal(calls,1);assert.equal(renewals,0);
});
