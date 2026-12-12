import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setLayoutState,setColorState,applySetColor} from '../set-instances.js';
import {STATIC_VERSION} from '../offline-files.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const piece=(id,setInstanceId)=>({userData:{id,setInstanceId,index:24,setSlot:'24:1',materialSlotStyles:{}}});
test('layout captures every scene object relative to the chosen controller',()=>{
 const items=[piece(1,'a'),piece(2,'b'),piece(3,null)];
 const studio={items,setControllers:new Map([['a',{position:{x:1,y:0,z:1},rotation:{y:0}}]]),exportState:()=>({items:items.map(m=>({...m.userData,position:[2,0,1],rotation:0}))})};
 const saved=setLayoutState(studio,{id:'a'});
 assert.deepEqual(saved.items.map(x=>x.id),[1,2,3]);
 assert.equal(new Set(saved.items.map(x=>x.setSlot)).size,3);
 assert.equal(saved.setControllers.length,1);
 assert.equal(saved.setControllers[0].id,'a');
 assert.deepEqual(items.map(x=>x.userData.setInstanceId),['a','b',null]);
 assert.deepEqual(setLayoutState({...studio,items:[],exportState:()=>({items:[]})},{id:'a'}).items,[]);
 assert.deepEqual(saved.items[0].position,[1,0,0]);
});
test('saved original wood clears a later override while restoring fabric only on the intended set',async()=>{
 const a=piece(1,'a'),b=piece(2,'b'),instance={id:'a'};
 const studio={items:[a,b],changed(){},async setMaterialSlotStyle(i,v,m){
  const styles=m.userData.materialSlotStyles;if(v)styles[i]=v;else delete styles[i];return true;
 }};
 a.userData.materialSlotStyles[0]={source:'cloud:blue'};
 const record={material_map:setColorState(studio,instance)};
 a.userData.materialSlotStyles={1:{source:'cloud:oak'}};
 assert.equal(await applySetColor(studio,instance,record),1);
 assert.deepEqual(a.userData.materialSlotStyles,{0:{source:'cloud:blue'}});
 assert.deepEqual(b.userData.materialSlotStyles,{});
 studio.setMaterialSlotStyle=async()=>false;
 await assert.rejects(applySetColor(studio,instance,record));
});
test('offline preset commits update both collections without replacing products or another account',async()=>{
 const src=read('offline-store.js');
 const record={ready:true,owner:'a',catalog:{sets:[{id:'s',products:[1]}]}};
 let writes=0;
 const operation=async(mode,cb)=>{const req=cb({get:()=>({result:record}),put:()=>writes++});req.onsuccess();};
 const cache=new Function('operation',"const KEY='current';"+src.slice(src.indexOf('export async function cachePresets'),src.indexOf('export const deleteRecord')).replace('export ','')+';return cachePresets')(operation);
 const rows=[{id:'s',layouts:[{id:1}],colorways:[{id:2}]}];
 await cache('b',rows);assert.equal(writes,0);
 await cache('a',rows);assert.equal(writes,1);
 assert.deepEqual(record.catalog.sets[0],{id:'s',products:[1],...rows[0]});
});
test('version check refuses a stale shell, defers while busy, activates on home and works without model sync',async()=>{
 const src=read('offline-ui.js'),code=src.slice(src.indexOf('export function updateChido'),src.indexOf('const notify=')).replace('export ','');
 let remote='release-b',safe=false,activated=0,updates=0;
 const reg={update:async()=>{updates++;}},nav={onLine:true};
 const check=new Function('navigator','startWorker','serverVersion','applyWorkerUpdate','safeToActivate','shellReady','STATIC_VERSION','setTimeout','clearTimeout','let manualUpdate,workerUpdateCheck,previousController;const showCheck=()=>{};'+code+';return updateChido')(nav,async()=>reg,async()=>remote,async()=>activated++,()=>safe,async()=>{},STATIC_VERSION,setTimeout,clearTimeout);
 await assert.rejects(check({force:true}),/release-b/);
 remote=STATIC_VERSION;assert.equal(await check({force:true}),'current');assert.equal(updates,2);
 remote='release-b';reg.waiting={};assert.equal(await check(),'pending');assert.equal(activated,0);
 safe=true;assert.equal(await check(),'updated');assert.equal(activated,1);
 nav.onLine=false;await assert.rejects(check(),/آفلاین/);
});
test('both preset types survive restart offline and retry with the original ID after a network failure',async()=>{
 const src=read('app.js'),code=src.slice(src.indexOf('const presetFlights='),src.indexOf("window.addEventListener('online',()=>void flushPresetQueue"));
 const set={id:'s'},storage=new Map(),nav={onLine:false},confirmed=[];
 let serial=0,fail=true;
 const save=async({clientId})=>{if(fail)throw Error('timeout');return {id:clientId};};
 const start=()=>new Function('cloudMembership','ownerKey','cloudSets','localStorage','crypto','navigator','saveOfficialLayout','saveOfficialColorway','cachePresets','withNetworkDeadline','document',
  "const arSheetMode='';"+code+';return {enqueuePreset,flushPresetQueue,pendingPresets,readPresetQueue}')(
  {role:'company_admin'},()=> 'c:u',[set],{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},{randomUUID:()=>String(++serial)},nav,save,save,async()=>confirmed.push(true),v=>v,{querySelector:()=>null});
 const first=start();
 first.enqueuePreset('layout','s',{},{});first.enqueuePreset('color','s',{},{});
 await first.flushPresetQueue();const next=start();
 assert.equal(next.pendingPresets(set,true)[0].id,'1');assert.equal(next.pendingPresets(set,false)[0].id,'2');
 nav.onLine=true;await next.flushPresetQueue();assert.equal(next.readPresetQueue().length,2);
 fail=false;await next.flushPresetQueue();
 assert.equal(next.readPresetQueue().length,0);assert.equal(confirmed.length,2);
 assert.equal(set.layouts[0].id,'1');assert.equal(set.colorways[0].id,'2');
});
