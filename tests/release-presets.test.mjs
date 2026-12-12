import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setLayoutState,setColorState,applySetColor,normalizeSetControllers,insertSet,applySetLayout,tickSetMotion} from '../set-instances.js';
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
 const cache=new Function('operation',"const KEY='current';"+src.slice(src.indexOf('export async function cachePresets'),src.indexOf('export async function cacheCatalogSnapshot')).replace('export ','')+';return cachePresets')(operation);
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

test('reopening an existing whole set reuses its controller and deduplicates old hidden references without adding objects',()=>{
 const first={userData:{setId:'s'}},second={userData:{setId:'s'}};
 const a=piece(1,'a'),b=piece(2,'b'),removed=[];
 const studio={items:[a,b],setControllers:new Map([['a',first],['b',second]]),presetControllerId:'b',root:{remove:o=>removed.push(o)}};
 assert.equal(insertSet(studio,{id:'s'},new Set()),'b');
 assert.deepEqual([...studio.setControllers.keys()],['b']);
 assert.deepEqual(removed,[first]);
 assert.equal(studio.items.length,2);
 assert.equal(a.userData.setInstanceId,'b');
 assert.notEqual(a.userData.setSlot,b.userData.setSlot);
 assert.equal(insertSet(studio,{id:'s'},new Set()),'b');
});
test('exact layout restores all scene objects using the existing controller and does not reject saved placement',()=>{
 const a=piece(1,'a'),b=piece(2,null),extra=piece(3,'other');
 for(const m of [a,b,extra]){m.position={x:0,y:0,z:0};m.rotation={y:0};m.visible=true;}
 const frame={position:{x:2,y:0,z:3},rotation:{y:0},userData:{setId:'s'}};
 const other={userData:{setId:'other'}},removed=[];
 const studio={items:[a,b,extra],setControllers:new Map([['a',frame],['other',other]]),root:{remove:o=>removed.push(o)},disposeObject(){},refreshAttachments(){},changed(){},select(){},collisionShape(){throw Error('exact snapshot must not run placement collision checks');}};
 const record={scene_state:{setPresetVersion:3,referenceFrame:'set-controller',setControllers:[{id:'saved',setId:'s',position:[0,0,0],yaw:0}],items:[{id:1,index:24,setSlot:'24:1',position:[1,0,0],rotation:0},{id:2,index:24,setSlot:'scene:24:1',position:[0,0,1],rotation:0}]}};
 assert.equal(applySetLayout(studio,{id:'a',setId:'s'},record,new Set([24])),true);
 tickSetMotion(studio,performance.now()+1000);
 assert.deepEqual(studio.items,[a,b]);
 assert.deepEqual([...studio.setControllers.keys()],['a']);
 assert.deepEqual(a.position,{x:3,y:0,z:3});
 assert.deepEqual(b.position,{x:2,y:0,z:4});
 assert.ok(removed.includes(extra));
 assert.ok(removed.includes(other));
});
test('preset UI has no controller dropdown and uses one vertical scrolling container',()=>{
 const app=read('app.js'),style=read('style.css');
 const panel=app.slice(app.indexOf('function renderSetPresets('),app.indexOf('function showSetSave('));
 assert.doesNotMatch(panel,/انتخاب ست|body\.insertBefore\(select/);
 assert.match(style,/Preset sheet: one vertical scrolling surface[\s\S]*overflow-y:auto!important/);
});
