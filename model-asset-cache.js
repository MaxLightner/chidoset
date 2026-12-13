
// Signed URLs are transport credentials, not asset identity. Renew an expired
// URL through Storage under the current authenticated user's RLS permissions.
import {assetIdentity,privateCacheKey,validRecord,getDevice} from './offline-store.js';
export async function fetchAsset(url,options={}){
 const u=new URL(url,globalThis.location?.href||'https://chidoset.ir/');
 const identity=assetIdentity(u.href);
 let record=null,cache=null,key=null,hit=null;
 if(identity&&globalThis.caches&&globalThis.localStorage){
  try{
   record=await validRecord(undefined,getDevice());
   if(record?.assetKeys?.includes(identity)){
    cache=await caches.open(record.cacheName);key=privateCacheKey(identity,globalThis.location.origin);hit=await cache.match(key);
    if(hit&&(u.searchParams.has('v')||globalThis.navigator?.onLine===false))return hit;
   }
  }catch(error){console.warn('Private asset cache unavailable',error);}
 }
 const network=async()=>{
  let response;
  if(!identity||u.searchParams.has('token'))response=await fetch(u.href,options);
  if(!identity||response&&![400,401,403].includes(response.status))return response;
  if(globalThis.navigator?.onLine===false)return response||new Response('Internet required',{status:503});
  const prefix='/storage/v1/object/sign/chido-assets/',path=decodeURIComponent(u.pathname.slice(prefix.length));
  const {supabase}=await import('./chido-cloud.js');
  const {data,error}=await supabase.storage.from('chido-assets').createSignedUrl(path,3600);
  if(error||!data?.signedUrl)return response||new Response('Asset unavailable',{status:403});
  const fresh=new URL(data.signedUrl);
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
 if(cache&&key&&response.ok&&!/text\/html/i.test(response.headers.get('Content-Type')||'')){
  try{
   const current=await validRecord(undefined,getDevice());
   if(current?.owner===record.owner&&current.cacheName===record.cacheName&&current.assetKeys?.includes(identity))await cache.put(key,response.clone());
  }catch(error){console.warn('Private asset cache write failed',error);}
 }
 return response;
}
// The AR tablet and the read-only web viewer use the same immutable GLB bytes.
const CACHE_NAME='chido-models-v1';
const MAX_MODELS=48;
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
 let cache=null,cacheKey=null;
 try{if(globalThis.caches&&new URL(url,globalThis.location?.href).origin===globalThis.location?.origin){cache=await caches.open(CACHE_NAME);cacheKey=modelCacheKey(url);}}
 catch(error){console.warn('GLB persistent cache unavailable',error);}
 if(cache){
  try{
   const hit=await cache.match(cacheKey);
   if(hit){
    const bytes=await hit.arrayBuffer();
    if(validGLB(bytes)){onProgress?.({loaded:bytes.byteLength,total:bytes.byteLength,progress:1,fromCache:true});return bytes;}
    await cache.delete(cacheKey);
   }
  }catch(error){console.warn('GLB cache read failed',error);}
 }
 const response=await fetchAsset(url,{mode:'cors',cache:'default'});
 if(!response.ok)throw Error(response.status===503||globalThis.navigator?.onLine===false?'این مدل هنوز روی دستگاه ذخیره نشده؛ برای دریافت آن به اینترنت نیاز است.':'دریافت مدل ناموفق بود ('+response.status+')');
 const cacheResponse=cache?response.clone():null;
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
  try{await cache.put(cacheKey,cacheResponse);const keys=await cache.keys();for(const old of keys.slice(0,Math.max(0,keys.length-MAX_MODELS)))await cache.delete(old);}
  catch(error){console.warn('GLB persistent cache write failed',error);}
 })();
 return bytes;
}


// Persistent, versioned swatch texture cache. Signed token is intentionally not part of identity.
const TEXTURE_CACHE_NAME='chido-textures-v2', MAX_TEXTURES=160;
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
  let cache=null,key='';
  try{if(globalThis.caches&&u.origin===globalThis.location?.origin){cache=await caches.open(TEXTURE_CACHE_NAME);key=textureCacheKey(url,hash);}}
  catch(error){console.warn('CHIDO texture cache unavailable',error);}
  if(cache){try{const hit=await cache.match(key);if(hit)return hit.blob();}catch(error){console.warn('Texture cache read failed',error);}}
  const response=await fetchAsset(u.href,{mode:'cors',cache:'default'});
  if(!response.ok)throw Error(response.status===503||globalThis.navigator?.onLine===false?'این تکسچر هنوز روی دستگاه ذخیره نشده؛ برای دریافت آن به اینترنت نیاز است.':'دریافت تکسچر ناموفق بود ('+response.status+')');
  const type=response.headers.get('content-type')||'';
  if(type&&!type.startsWith('image/')&&!type.startsWith('application/octet-stream'))
    throw Error('Invalid texture response');
  const clone=cache?response.clone():null,blob=await response.blob();
  if(cache&&clone)void(async()=>{try{
    await cache.put(key,clone);
    const keys=await cache.keys();
    for(const item of keys.slice(0,Math.max(0,keys.length-MAX_TEXTURES)))await cache.delete(item);
  }catch(error){console.warn('Texture cache write failed',error);}})();
  return blob;
}
