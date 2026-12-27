
// Signed URLs are transport credentials, not asset identity. Renew an expired
// URL through Storage under the current authenticated user's RLS permissions.
import {assetIdentity,privateCacheKey,validRecord,getDevice} from './offline-store.js';
export async function fetchAsset(url,options={}){
 if(globalThis.location?.pathname.replace(/\/$/,'')==='/demo')return (await import('./demo-client.js')).demoFetchAsset(url,options);
 const u=new URL(url,globalThis.location?.href||'https://chidoset.ir/');
 const identity=assetIdentity(u.href);
 const model=!!identity&&u.pathname.startsWith('/storage/v1/object/sign/chido-assets/models/')&&u.pathname.toLowerCase().endsWith('.glb');
 let record=null,cache=null,key=null,hit=null;
 if(identity&&globalThis.caches&&globalThis.localStorage){
  try{
   record=await validRecord(undefined,getDevice());if(viewerOwner&&record?.owner!==viewerOwner)record=null;
   if(record?.assetKeys?.includes(identity)){
    cache=await caches.open(record.cacheName);key=privateCacheKey(identity,globalThis.location.origin);hit=await cache.match(key);
    if(hit&&model&&!validGLB(await hit.clone().arrayBuffer())){await cache.delete(key);hit=null;}
    if(hit&&(model||u.searchParams.has('v')||/\.v\d+\.[^/]+\.glb$/i.test(u.pathname)||globalThis.navigator?.onLine===false))return hit;
   }
  }catch(error){console.warn('Private asset cache unavailable',error);}
 }
 const network=async()=>{
  let response;
  if((!model||viewerOwner)&&(!identity||u.searchParams.has('token')))response=await fetch(u.href,options);
  if(!identity||response&&![400,401,403].includes(response.status))return response;
  if(globalThis.navigator?.onLine===false)return response||new Response('Internet required',{status:503});
  const prefix='/storage/v1/object/sign/chido-assets/',path=decodeURIComponent(u.pathname.slice(prefix.length));
  const {supabase,signKaliteAsset,signModelAsset}=await import('./chido-cloud.js');
  let signedUrl;
  if(model)signedUrl=await signModelAsset(path);
  else if(path.startsWith('materials/'))signedUrl=await signKaliteAsset(path);
  else{const {data,error}=await supabase.storage.from('chido-assets').createSignedUrl(path,3600);if(error||!data?.signedUrl)return response||new Response('Asset unavailable',{status:403});signedUrl=data.signedUrl;}
  const fresh=new URL(signedUrl);
  if(fresh.origin!==u.origin||fresh.pathname!==u.pathname)return response||new Response('Asset unavailable',{status:403});
  if(u.searchParams.has('v'))fresh.searchParams.set('v',u.searchParams.get('v'));
  return fetch(fresh.href,{...options,cache:'no-store'});
 };
 let response;try{response=await network();}catch(error){
  if(hit)return hit;
  if(globalThis.navigator?.onLine===false)throw Error('این فایل هنوز روی دستگاه ذخیره نشده؛ برای دریافت آن به اینترنت نیاز است.');
  throw error;
 }
 if(hit&&response.status>=500)return hit;
 if(!model&&identity&&globalThis.caches&&response.ok&&!/text\/html/i.test(response.headers.get('Content-Type')||'')){
  try{
   const current=await validRecord(undefined,getDevice());
   if(current?.owner&&(!viewerOwner||viewerOwner===current.owner)&&(!record||current.owner===record.owner&&current.cacheName===record.cacheName)&&current.assetKeys?.includes(identity)){
    const destination=cache||await caches.open(current.cacheName);
    await destination.put(key||privateCacheKey(identity,globalThis.location.origin),response.clone());
   }
  }catch(error){console.warn('Private asset cache write failed',error);}
 }
 return response;
}
// One account-scoped cache for private assets, one public cache for bundled assets.
// Delete previous revisions only after the replacement has actually been validated.
const PUBLIC_CACHE='chido-public-assets-v1';
const DEMO_CACHE='chido-demo-assets-v1';
const isDemo=()=>globalThis.location?.pathname.replace(/\/$/,'')==='/demo';
function demoPrivateAsset(url,kind){try{const u=new URL(url,location.href);return isDemo()&&!!assetIdentity(u.href)&&u.pathname.startsWith('/storage/v1/object/sign/chido-assets/'+kind+'/');}catch{return false;}}
async function storePrivateModel(url,bytes){
 if(isDemo()||!globalThis.caches||!globalThis.localStorage)return;
 const identity=assetIdentity(url);if(!identity)return;
 try{const r=await validRecord(undefined,getDevice());if(!r?.assetKeys?.includes(identity)||viewerOwner&&r.owner!==viewerOwner)return;
  const cache=await caches.open(r.cacheName),key=privateCacheKey(identity,location.origin);
  if(!await cache.match(key))await cache.put(key,new Response(bytes,{headers:{'Content-Type':'model/gltf-binary'}}));
 }catch(error){console.warn('Private model cache write failed',error);}
}
// Account-scoped persistent cache, enabled only after viewer authentication.
let viewerOwner='';
export function setViewerCacheOwner(member){viewerOwner=member?.company_id&&member?.user?.id?member.company_id+':'+member.user.id:'';}
async function viewerAssetSlot(url){
 if(!viewerOwner||!globalThis.caches)return null;
 const u=new URL(url,location.href);if(u.origin===location.origin)return null;
 const identity=assetIdentity(u.href)||((/\/(models|materials)\//.test(u.pathname)&&u.protocol==='https:')?u.origin+u.pathname+(u.searchParams.has('v')?'?v='+encodeURIComponent(u.searchParams.get('v')):''):'');
 if(!identity)return null;
 const owner=viewerOwner;try{const cache=await caches.open('chido-live-assets-v1-'+encodeURIComponent(owner));return viewerOwner===owner?{cache,key:privateCacheKey(identity,location.origin),owner}:null;}catch{return null;}
}
async function storeViewerAsset(slot,response){
 if(!slot||!response||viewerOwner!==slot.owner)return;
 try{await slot.cache.put(slot.key,response);}catch(error){console.warn('Live asset cache write failed',error);}
}
function logicalAsset(value){
 const u=new URL(value,globalThis.location?.href||'https://chidoset.ir/');
 return u.origin+decodeURIComponent(u.pathname).replace(/\.v\d+\.[a-z0-9_-]+(?=\.glb$)/i,'');
}
function decodedCacheAsset(key){
 try{const u=new URL(key.url||key);const match=u.pathname.match(/\/__(?:chido_offline_asset|chido-glb-cache|chido-tex-cache)__\/(.+)$/);return match?decodeURIComponent(match[1]):u.href;}catch{return '';}
}
async function pruneRevisions(cache,current,keep){
 const logical=logicalAsset(current);
 for(const key of await cache.keys()){
  if(key.url===keep)continue;
  const old=decodedCacheAsset(key);if(old&&logicalAsset(old)===logical)await cache.delete(key);
 }
}
async function finishPrivateRevision(url){
 if(globalThis.location?.pathname.replace(/\/$/,'')==='/demo')return;
 const identity=assetIdentity(url);if(!identity||!globalThis.caches||!globalThis.localStorage)return;
 try{
  const record=await validRecord(undefined,getDevice());if(!record?.assetKeys?.includes(identity))return;
  const cache=await caches.open(record.cacheName),key=privateCacheKey(identity,location.origin);
  if(await cache.match(key))await pruneRevisions(cache,identity,key);
 }catch(error){console.warn('Old model revision cleanup failed',error);}
}
async function publicCacheHit(cache,key,legacyName,legacyKey){
 let hit=await cache.match(key);
 if(!hit){const legacy=await caches.open(legacyName);hit=await legacy.match(legacyKey);if(hit)await cache.put(key,hit.clone()).catch(()=>{});}
 return hit;
}
// The AR tablet and the read-only web viewer use the same immutable GLB bytes.
const CACHE_NAME='chido-models-v1';
const keyForDemo=url=>modelCacheKey(url);

export function modelCacheKey(url){
 const parsed=new URL(url,globalThis.location?.href||'https://maxlightner.github.io/chidoset/');
 const version=parsed.searchParams.get('v')||'';
 const identity=parsed.origin+parsed.pathname+(version?'?v='+version:'');
 return new URL('__chido-glb-cache__/'+encodeURIComponent(identity),globalThis.location?.origin||'https://maxlightner.github.io').href;
}
function validGLB(bytes){
 if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<20)return false;
 const view=new DataView(bytes);
 return view.getUint32(0,true)===0x46546c67&&view.getUint32(4,true)===2&&view.getUint32(8,true)===bytes.byteLength;
}
const pendingModels=new Map();
export async function loadModelBytes(url,onProgress=()=>{}){
 const key=modelCacheKey(url);
 if(pendingModels.has(key))return pendingModels.get(key);
 const pending=readModelBytes(url,onProgress).finally(()=>pendingModels.delete(key));
 pendingModels.set(key,pending);
 return pending;
}
async function readModelBytes(url,onProgress){
 const viewer=await viewerAssetSlot(url);
 if(viewer){try{const hit=await viewer.cache.match(viewer.key);if(hit){const bytes=await hit.arrayBuffer();if(validGLB(bytes)){onProgress?.({loaded:bytes.byteLength,total:bytes.byteLength,progress:1,fromCache:true});return bytes;}await viewer.cache.delete(viewer.key);}}catch(error){console.warn('Live GLB cache read failed',error);}}
 let cache=null,cacheKey=null;const demo=demoPrivateAsset(url,'models');
 try{if(globalThis.caches&&demo){cache=await caches.open(DEMO_CACHE);cacheKey=keyForDemo(url);}else if(globalThis.caches&&new URL(url,globalThis.location?.href).origin===globalThis.location?.origin){cache=await caches.open(PUBLIC_CACHE);cacheKey=new URL(url,globalThis.location.href).href;}}
 catch(error){console.warn('GLB persistent cache unavailable',error);}
 if(cache){
  try{
   const hit=demo?await cache.match(cacheKey):await publicCacheHit(cache,cacheKey,CACHE_NAME,modelCacheKey(url));
   if(hit){
    const bytes=await hit.arrayBuffer();
    if(validGLB(bytes)){onProgress?.({loaded:bytes.byteLength,total:bytes.byteLength,progress:1,fromCache:true});await pruneRevisions(cache,demo?url:cacheKey,cacheKey).catch(()=>{});return bytes;}
    await cache.delete(cacheKey);
   }
  }catch(error){console.warn('GLB cache read failed',error);}
 }
 const response=await fetchAsset(url,{mode:'cors',cache:'default'});
 if(!response.ok)throw Error(response.status===503||globalThis.navigator?.onLine===false?'این مدل هنوز روی دستگاه ذخیره نشده؛ برای دریافت آن به اینترنت نیاز است.':'دریافت مدل ناموفق بود ('+response.status+')');
 const cacheResponse=cache?response.clone():null,viewerResponse=viewer?response.clone():null;
 const total=Number(response.headers.get('content-length'))||0;
 let bytes;
 if(response.body?.getReader){
  const reader=response.body.getReader(),chunks=[];let loaded=0;
  while(true){
   const {done,value}=await reader.read();if(done)break;
   if(!value?.byteLength)continue;
   chunks.push(value);loaded+=value.byteLength;
   onProgress?.({loaded,total:total||null,progress:total?Math.min(1,loaded/total):null,fromCache:false});
  }
  const joined=new Uint8Array(loaded);let offset=0;
  for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.byteLength;}
  bytes=joined.buffer;
 }else{
  bytes=await response.arrayBuffer();
  onProgress?.({loaded:bytes.byteLength,total:total||null,progress:total?Math.min(1,bytes.byteLength/total):null,fromCache:false});
 }
 if(!validGLB(bytes))throw Error('Invalid GLB model data');
 onProgress?.({loaded:bytes.byteLength,total:total||bytes.byteLength,progress:1,fromCache:false});
 if(cache&&cacheResponse)await (async()=>{
  try{await cache.put(cacheKey,cacheResponse);await pruneRevisions(cache,cacheKey,cacheKey);if(!demo){const old=await caches.open(CACHE_NAME);await pruneRevisions(old,cacheKey,'');}}
  catch(error){console.warn('GLB persistent cache write failed',error);}
 })();
 await storeViewerAsset(viewer,viewerResponse);
 await storePrivateModel(url,bytes);
 await finishPrivateRevision(url);
 return bytes;
}


// Persistent, versioned swatch texture cache. Signed token is intentionally not part of identity.
const TEXTURE_CACHE_NAME='chido-textures-v2';
export function textureCacheKey(url,hash=''){
  const u=new URL(url,globalThis.location?.href||'https://chidoset.ir/');
  const version=hash||u.searchParams.get('v')||'';
  const identity=u.origin+u.pathname+(version?'?v='+encodeURIComponent(version):'');
  return new URL('__chido-tex-cache__/'+encodeURIComponent(identity),
    globalThis.location?.origin||'https://chidoset.ir').href;
}
export async function loadTextureBlob(url,hash=''){
  if(!url)throw Error('Missing cloud swatch URL');
  const u=new URL(url,globalThis.location?.href||'https://chidoset.ir/');
  if(hash)u.searchParams.set('v',hash);
  const viewer=await viewerAssetSlot(u.href);
 if(viewer){try{const hit=await viewer.cache.match(viewer.key);if(hit){const blob=await hit.blob();if(blob.size>0)return blob;await viewer.cache.delete(viewer.key);}}catch(error){console.warn('Live texture cache read failed',error);}}
 let cache=null,key='';const demo=demoPrivateAsset(u.href,'materials');
  try{if(globalThis.caches&&demo){cache=await caches.open(DEMO_CACHE);key=textureCacheKey(u.href,hash);}else if(globalThis.caches&&u.origin===globalThis.location?.origin){cache=await caches.open(PUBLIC_CACHE);key=u.href;}}
  catch(error){console.warn('CHIDO texture cache unavailable',error);}
  if(cache){try{const hit=demo?await cache.match(key):await publicCacheHit(cache,key,TEXTURE_CACHE_NAME,textureCacheKey(url,hash));if(hit)return hit.blob();}catch(error){console.warn('Texture cache read failed',error);}}
  const response=await fetchAsset(u.href,{mode:'cors',cache:'default'});
  if(!response.ok)throw Error(response.status===503||globalThis.navigator?.onLine===false?'این تکسچر هنوز روی دستگاه ذخیره نشده؛ برای دریافت آن به اینترنت نیاز است.':'دریافت تکسچر ناموفق بود ('+response.status+')');
  const type=response.headers.get('content-type')||'';
  if(type&&!type.startsWith('image/')&&!type.startsWith('application/octet-stream'))
    throw Error('Invalid texture response');
  const clone=cache?response.clone():null,viewerResponse=viewer?response.clone():null,blob=await response.blob();if(!blob.size)throw Error('Empty texture response');
  if(cache&&clone)try{await cache.put(key,clone);await pruneRevisions(cache,demo?u.href:key,key);if(!demo)await pruneRevisions(await caches.open(TEXTURE_CACHE_NAME),key,'');}catch(error){console.warn('Texture cache write failed',error);}
  await storeViewerAsset(viewer,viewerResponse);
  await finishPrivateRevision(u.href);
  return blob;
}

// Refresh only previously downloaded models whose server revision has changed.
// New/unused models are still fetched exclusively on demand.
export async function refreshCachedModelRevisions(previous,record,rows){
 if(!previous||!record||previous.owner!==record.owner||!globalThis.caches)return [];
 const {catalogAssetURL,getAssetSyncHash}=await import('./cloud-product-registry.js');
 const oldRows=new Map((previous.catalog?.unified?.products||[]).map(p=>[Number(p.catalog_index),p]));
 const oldManifest=new Map((previous.catalog?.unified?.manifestRows||[]).map(p=>[p.storage_path,p.file_hash]));
 const results=[];
 for(const row of rows||[]){
  const prior=oldRows.get(Number(row.catalog_index));if(!prior)continue;
  const path=prior.live_glb_path||prior.asset_path,nextPath=row.live_glb_path||row.asset_path;
  const old=catalogAssetURL(prior.asset_url,path,prior.glb_hash||oldManifest.get(path)||'');
  const next=catalogAssetURL(row.asset_url,nextPath,row.glb_hash||getAssetSyncHash(nextPath)||'');
  if(!old||!next||modelCacheKey(old)===modelCacheKey(next))continue;
  if(globalThis.navigator?.onLine===false)break;
  try{
   const identity=assetIdentity(old);let hit;
   if(identity){const cache=await caches.open(previous.cacheName);hit=await cache.match(privateCacheKey(identity,location.origin));}
   else if(new URL(old).origin===location.origin){hit=await (await caches.open(PUBLIC_CACHE)).match(old)||await (await caches.open(CACHE_NAME)).match(modelCacheKey(old));}
   if(!hit)continue;
   await loadModelBytes(next);
   const current=await validRecord(undefined,getDevice());if(current?.owner!==record.owner)break;
   const nextIdentity=assetIdentity(next);
   const stored=nextIdentity?await (await caches.open(current.cacheName)).match(privateCacheKey(nextIdentity,location.origin)):await (await caches.open(PUBLIC_CACHE)).match(next);
   if(!stored)throw Error('نسخه جدید روی حافظه دستگاه ثبت نشد.');
   // The previous version can have a different storage path.
   if(identity)await (await caches.open(previous.cacheName)).delete(privateCacheKey(identity,location.origin));
   else{await (await caches.open(PUBLIC_CACHE)).delete(old);await (await caches.open(CACHE_NAME)).delete(modelCacheKey(old));}
   results.push({index:row.catalog_index,updated:true});
  }catch(error){results.push({index:row.catalog_index,updated:false,message:error.message});}
 }
 return results;
}
