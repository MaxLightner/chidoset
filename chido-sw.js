import {STATIC_VERSION,STATIC_FILES} from './offline-files.js';
import {assetIdentity,privateCacheKey,validRecord} from './offline-store.js';
const CACHE='chido-app-'+STATIC_VERSION,root=new URL('./',self.location.href),files=new Set(STATIC_FILES.map(p=>new URL(p,root).pathname));
const canonical=u=>new URL(u.pathname,u.origin).href;
// Stage a complete version; never overwrite the previous working app on a failed download.
async function fetchStatic(path,url){
 let failure;
 for(let attempt=0;attempt<3;attempt++){
  try{
   const res=await fetch(url.href,{cache:'reload',signal:AbortSignal.timeout(30000)});
   if(!res.ok)throw Error('HTTP '+res.status+' for '+path);
   if(!path.endsWith('.html')&&/text\/html/i.test(res.headers.get('Content-Type')||''))throw Error('Unexpected HTML for '+path);
   return res;
  }catch(error){failure=error;if(attempt<2)await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));}
 }
 throw failure;
}
async function fill(){
 const cache=await caches.open(CACHE),paths=[...STATIC_FILES];
 // Wait for all in-flight writes before deciding whether the staged cache is complete.
 const results=await Promise.allSettled(Array.from({length:6},async()=>{while(paths.length){const path=paths.shift(),url=new URL(path,root);const res=await fetchStatic(path,url);await cache.put(url.href,res);}}));
 const failed=results.find(result=>result.status==='rejected');
 if(failed){await caches.delete(CACHE);throw failed.reason;}
}
self.addEventListener('install',e=>e.waitUntil(fill()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const name of await caches.keys())if(name.startsWith('chido-app-')&&name!==CACHE)await caches.delete(name);await self.clients.claim();})()));
self.addEventListener('message',e=>{if(e.data?.type==='CHIDO_ACTIVATE_UPDATE'){e.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});const appWindows=windows.filter(c=>new URL(c.url).pathname===new URL('index.html',root).pathname);if(appWindows.length>1){e.ports[0]?.postMessage({ok:false});return;}e.ports[0]?.postMessage({ok:true});await self.skipWaiting();})());return;}if(e.data?.type==='CHIDO_OFFLINE_STATUS'){e.waitUntil((async()=>{const c=await caches.open(CACHE),keys=await c.keys();e.ports[0]?.postMessage({ready:STATIC_FILES.every(p=>keys.some(k=>k.url===new URL(p,root).href)),version:STATIC_VERSION});})());}});
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;const u=new URL(req.url);
 if(u.origin===root.origin&&req.mode==='navigate'&&(u.pathname===root.pathname||u.pathname===new URL('index.html',root).pathname)){
  event.respondWith((async()=>{const c=await caches.open(CACHE);return (await c.match(new URL('index.html',root).href))||new Response('CHIDO requires its initial online setup.',{status:503});})());return;
 }
 if(u.origin===root.origin&&files.has(u.pathname)){
  event.respondWith((async()=>{const c=await caches.open(CACHE);const stored=await c.match(canonical(u));if(stored)return stored;try{const res=await fetch(req);if(res.ok)return res;}catch{}return (await c.match(canonical(u)))||new Response('Offline asset unavailable',{status:503});})());return;
 }
 const identity=assetIdentity(u.href);if(identity){event.respondWith((async()=>{
  // Never cache auth, database, API responses, or arbitrary signed objects. Only explicitly prepared assets.
  const r=await validRecord();if(r?.assetKeys?.includes(identity)){const c=await caches.open(r.cacheName),hit=await c.match(privateCacheKey(identity,root.origin));if(hit)return hit;}
  return fetch(req);
 })());}
});
