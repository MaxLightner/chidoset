// Only a server-signed, device-bound, unexpired grant can unlock a prepared local catalog.
export const DAY=86400000,LEASE_MAX=30*DAY,PRIVATE_PREFIX='chido-offline-private-v1-';
const DB='chido-offline-v1',KEY='current',DEVICE='chido:offline-device:v1';
const b64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
export const ownerKey=m=>m?.company_id&&m?.user?.id?m.company_id+':'+m.user.id:'';
export function getDevice(){let id=localStorage.getItem(DEVICE);if(!id){id=crypto.randomUUID();localStorage.setItem(DEVICE,id);}return id;}
async function database(){return new Promise((resolve,reject)=>{const request=indexedDB.open(DB,1);request.onupgradeneeded=()=>request.result.createObjectStore('records');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
async function operation(mode,action){const db=await database();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('records',mode),req=action(tx.objectStore('records'));tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}}
export const readRecord=()=>operation('readonly',s=>s.get(KEY));
export const writeRecord=value=>operation('readwrite',s=>s.put(value,KEY));
// Update only presets in an existing prepared library. Never rewrite the lease
// or resurrect an account that signed out during a network request.
export async function cachePresets(owner,sets){
 if(!owner||!sets.length)return;
 const byId=new Map(sets.map(s=>[s.id,s]));
 await operation('readwrite',store=>{
  const req=store.get(KEY);
  req.onsuccess=()=>{
   const record=req.result;
   if(!record?.ready||record.owner!==owner||!record.catalog?.sets)return;
   let changed=false;
   for(const cached of record.catalog.sets){
    const latest=byId.get(cached.id);
    if(!latest)continue;
    for(const field of ['layouts','colorways']){
     if(Array.isArray(latest[field])&&JSON.stringify(cached[field])!==JSON.stringify(latest[field])){
      cached[field]=latest[field];changed=true;
     }
    }
   }
   if(changed){record.presetsWrittenAt=Date.now();store.put(record,KEY);}
  };
  return req;
 });
}
// Update metadata without purging downloaded files or renewing the authorization.
export async function cacheCatalogSnapshot(owner,catalog,assetKeys,{startedAt=Date.now(),materialKeys=[]}={}){
 if(!owner||!catalog?.unified||!Array.isArray(catalog.unified.products))return;
 await operation('readwrite',store=>{
  const req=store.get(KEY);req.onsuccess=()=>{
   const record=req.result;if(!record?.ready||record.owner!==owner||Number(record.catalogFetchedAt||0)>startedAt)return;
   const previous=record.catalog?.unified||{};
   const materials=Array.isArray(catalog.unified.materials)?catalog.unified.materials:previous.materials||[];
   const manifestRows=Array.isArray(catalog.unified.manifestRows)?catalog.unified.manifestRows:previous.manifestRows||[];
   // A failed optional palette request must not prevent saving new model metadata.
   const sets=Number(record.presetsWrittenAt||0)>startedAt?catalog.sets.map(set=>{
    const cached=record.catalog?.sets?.find(s=>s.id===set.id);
    return cached?{...set,layouts:cached.layouts,colorways:cached.colorways}:set;
   }):catalog.sets;
   record.catalog={...catalog,sets,unified:{...catalog.unified,materials,manifestRows}};
   record.materialKeys??=materialKeys;record.productKeys=[...new Set(assetKeys)];record.assetKeys=[...new Set([...record.productKeys,...(record.materialKeys||[])])];record.catalogFetchedAt=startedAt;
   store.put(record,KEY);
  };return req;
 });
}
// Palette refresh is independent of model/set refresh and never rewrites either.
export async function cacheMaterialSnapshot(owner,materials,keys,startedAt=Date.now()){
 if(!owner||!Array.isArray(materials))return;
 await operation('readwrite',store=>{const req=store.get(KEY);req.onsuccess=()=>{
  const r=req.result;if(!r?.ready||r.owner!==owner||Number(r.materialFetchedAt||0)>startedAt)return;
  r.catalog.unified.materials=materials;r.materialKeys=[...new Set(keys)];
  r.assetKeys=[...new Set([...(r.productKeys||r.assetKeys||[]),...r.materialKeys])];r.materialFetchedAt=startedAt;
  store.put(r,KEY);
 };return req;});
}
// Update the lease clock atomically, never write an old copy of the catalog.
async function touchRecord(owner){
 await operation('readwrite',store=>{const req=store.get(KEY);req.onsuccess=()=>{
  const r=req.result;if(r?.owner===owner){r.lastSeen=Math.max(Date.now(),r.lastSeen||0);store.put(r,KEY);}
 };return req;});
}
export const deleteRecord=()=>operation('readwrite',s=>s.delete(KEY));
export async function verifyOfflineGrant(grant,{device,now=Date.now(),lastSeen=0}={}){
 try{
  if(!grant?.payload||!grant?.signature||!grant?.publicKey)return null;
  const key=await crypto.subtle.importKey('raw',b64(grant.publicKey),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const bytes=b64(grant.payload);
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,b64(grant.signature),bytes))return null;
  const p=JSON.parse(new TextDecoder().decode(bytes));
  if(p.version!==1||!ownerKey(p.membership)||p.device!==device||!Number.isFinite(p.issuedAt)||!Number.isFinite(p.expiresAt)||p.expiresAt<=now||p.expiresAt-p.issuedAt>LEASE_MAX||p.issuedAt>now+300000||lastSeen>now+300000)return null;
  return p;
 }catch{return null;}
}
export async function validRecord(record=undefined,device=undefined){
 try{const r=record||await readRecord();if(!r?.ready||!r.device||!r.catalog||!r.cacheName)return null;
  const grant=await verifyOfflineGrant(r.grant,{device:device||r.device,lastSeen:r.lastSeen});
  if(!grant||ownerKey(grant.membership)!==r.owner||!r.cacheName.startsWith(PRIVATE_PREFIX+r.owner+'-'))return null;
  return {...r,lease:grant};
 }catch{return null;}
}
// Signed tokens rotate frequently. Hash/version remains part of asset identity.
export function assetIdentity(value,base=globalThis.location?.href){
 try{const u=new URL(value,base);if(u.origin!=='https://zeeztpblibcqtxompvxa.supabase.co'||!u.pathname.startsWith('/storage/v1/object/sign/chido-assets/'))return '';
  const v=u.searchParams.get('v');return u.origin+u.pathname+(v?'?v='+encodeURIComponent(v):'');
 }catch{return '';}
}
export function privateCacheKey(identity,origin=globalThis.location.origin){return origin+'/__chido_offline_asset__/'+encodeURIComponent(identity);}
export async function clearOffline(){await deleteRecord().catch(()=>{});if(globalThis.caches)for(const n of await caches.keys())if(n.startsWith(PRIVATE_PREFIX)||n==='chido-models-v1'||n==='chido-textures-v2')await caches.delete(n);}
export async function readOfflineMembership(){const r=await validRecord(undefined,getDevice());if(!r)return null;await touchRecord(r.owner).catch(()=>{});return r.lease.membership;}
