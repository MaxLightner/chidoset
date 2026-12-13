import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import vm from 'node:vm';
import {STATIC_VERSION} from '../offline-files.js';
const code=readFileSync(new URL('../chido-sw.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
const digest=s=>createHash('sha256').update(s).digest('hex');
const origin='https://chidoset.ir/',current='chido-app-'+STATIC_VERSION,previous='chido-app-old',pinCache='chido-client-releases-v1';
function worker(fetcher,{hasRelease=true,old=false}={}){
 const handlers={},maps=new Map(),clients=new Map([['app',{id:'app',url:origin+'index.html#welcome'}],['site',{id:'site',url:origin+'website/'}],['login',{id:'login',url:origin+'login.html'}]]);
 const getMap=n=>{if(!maps.has(n))maps.set(n,new Map());return maps.get(n);};
 const seed=(n,k,v)=>getMap(n).set(k,new Response(v));
 if(hasRelease){seed(current,origin+'index.html','offline');seed(current,origin+'app.js','offline');}
 if(old){seed(previous,origin+'index.html','old');seed(previous,origin+'app.js','old');seed(pinCache,origin+'__chido_client_release__/app',previous);}
 seed('private','asset','offline');
 const self={location:{href:origin+'chido-sw.js'},addEventListener:(n,fn)=>handlers[n]=fn,clients:{get:async id=>clients.get(id),matchAll:async()=>[...clients.values()],claim:async()=>{}},skipWaiting:async()=>{}};
 const caches={open:async n=>({match:async key=>getMap(n).get(typeof key==='string'?key:key.url)?.clone(),put:async(key,res)=>getMap(n).set(typeof key==='string'?key:key.url,res.clone()),delete:async key=>getMap(n).delete(typeof key==='string'?key:key.url),keys:async()=>[...getMap(n).keys()].map(url=>({url}))}),keys:async()=>[...maps.keys()],delete:async n=>maps.delete(n)};
 const context={self,STATIC_VERSION,STATIC_FILES:['index.html','app.js'],STATIC_HASHES:{'index.html':digest('offline'),'app.js':digest('offline')},assetIdentity:u=>u.includes('/private/')?'asset':null,validRecord:async()=>({cacheName:'private',assetKeys:['asset']}),privateCacheKey:k=>k,URL,Request,Headers,Response,AbortController,crypto:webcrypto,setTimeout,clearTimeout,console:{warn(){}},fetch:fetcher,caches};
 vm.runInNewContext(code,context);
 const dispatch=(url,mode='cors',clientId='app')=>{let result;handlers.fetch({clientId,resultingClientId:clientId,request:mode==='navigate'?{url,mode,method:'GET'}:new Request(url,{mode}),respondWith:p=>{result=p;}});return result;};
 return {dispatch,maps,seed,handlers};
}
test('complete installed release makes no repeated static network requests',async()=>{
 let calls=0;const {dispatch}=worker(async()=>{calls++;return new Response('online');});
 assert.equal(await (await dispatch(origin+'index.html','navigate')).text(),'offline');
 assert.equal(await (await dispatch(origin+'app.js?v=5')).text(),'offline');
 assert.equal(calls,0);
});
test('missing current asset is repaired only from digest-matched network bytes',async()=>{
 const {dispatch}=worker(async()=>new Response('offline'),{hasRelease:false});
 assert.equal(await (await dispatch(origin+'index.html','navigate')).text(),'offline');
 const bad=worker(async()=>new Response('different release'),{hasRelease:false});
 assert.equal((await bad.dispatch(origin+'app.js?v=5')).status,503);
});
test('504 and network failures preserve the prepared offline shell',async()=>{
 for(const fetcher of [async()=>new Response('gateway',{status:504}),async()=>{throw Error('offline');}]){
  const {dispatch}=worker(fetcher);
  assert.equal(await (await dispatch(origin+'index.html','navigate')).text(),'offline');
  assert.equal(await (await dispatch(origin+'app.js?v=5')).text(),'offline');
 }
});
test('marketing and login clients bypass app cache even for shared root assets',async()=>{
 const {dispatch}=worker(async()=>new Response('online'));
 for(const path of ['','website/','website/app.js','login.html','company.html'])assert.equal(dispatch(origin+path,'navigate','site'),undefined);
 assert.equal(dispatch(origin+'website/app.js','cors','site'),undefined);
 for(const id of ['site','login'])assert.equal(await (await dispatch(origin+'app.js','cors',id)).text(),'online');
 assert.equal(dispatch(origin+'offline-files.js?release-check=1'),undefined);
});
test('an already-open previous client keeps its pinned release until navigation',async()=>{
 const {dispatch,maps}=worker(async()=>new Response('different release'),{old:true});
 assert.equal(await (await dispatch(origin+'app.js?v=old')).text(),'old');
 maps.get(previous).delete(origin+'app.js');
 assert.equal((await dispatch(origin+'app.js?v=old')).status,503);
 assert.equal(await (await dispatch(origin+'index.html','navigate')).text(),'offline');
 assert.equal(await (await dispatch(origin+'app.js?v=new')).text(),'offline');
});
test('private prepared assets prefer network and preserve access denials',async()=>{
 const online=worker(async()=>new Response('online'));
 assert.equal(await (await online.dispatch('https://storage.example/private/a')).text(),'online');
 const down=worker(async()=>new Response('gateway',{status:504}));
 assert.equal(await (await down.dispatch('https://storage.example/private/a')).text(),'offline');
 const denied=worker(async()=>new Response('denied',{status:403}));
 assert.equal((await denied.dispatch('https://storage.example/private/a')).status,403);
 assert.equal(await (await down.dispatch('https://storage.example/private/a','cors','site')).text(),'gateway');
});
test('failed staged release never destroys the previous working cache',async()=>{
 const {handlers,maps}=worker(async()=>new Response('wrong bytes'),{hasRelease:false,old:true});
 let installing;
 handlers.install({waitUntil:p=>{installing=p;}});
 await assert.rejects(installing,/Version mismatch/);
 assert.equal(maps.has(previous),true);
 assert.equal(maps.has(current),false);
});
