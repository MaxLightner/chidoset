import {STATIC_VERSION,STATIC_FILES} from './offline-files.js';
import {assetIdentity,privateCacheKey,validRecord} from './offline-store.js';
const CACHE='chido-app-'+STATIC_VERSION,root=new URL('./',self.location.href),files=new Set(STATIC_FILES.map(p=>new URL(p,root).pathname));
const canonical=u=>new URL(u.pathname,u.origin).href;
async function fill(){
 const cache=await caches.open(CACHE);const paths=[...STATIC_FILES];
 await Promise.all(Array.from({length:6},async()=>{while(paths.length){const path=paths.shift(),url=new URL(path,root);const res=await fetch(url.href,{cache:'reload'});if(!res.ok)throw Error('Missing offline app file: '+path);await cache.put(url.href,res);}}));
}
self.addEventListener('install',e=>e.waitUntil(fill().then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const name of await caches.keys())if(name.startsWith('chido-app-')&&name!==CACHE)await caches.delete(name);await self.clients.claim();})()));
self.addEventListener('message',e=>{if(e.data?.type==='CHIDO_OFFLINE_STATUS'){e.waitUntil((async()=>{const c=await caches.open(CACHE),keys=await c.keys();e.ports[0]?.postMessage({ready:STATIC_FILES.every(p=>keys.some(k=>k.url===new URL(p,root).href)),version:STATIC_VERSION});})());}});
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;const u=new URL(req.url);
 if(u.origin===root.origin&&req.mode==='navigate'&&(u.pathname===root.pathname||u.pathname===new URL('index.html',root).pathname)){
  event.respondWith((async()=>{const c=await caches.open(CACHE);try{const res=await fetch(req);if(res.ok){await c.put(new URL('index.html',root).href,res.clone());return res;}}catch{}return (await c.match(new URL('index.html',root).href))||new Response('CHIDO requires its initial online setup.',{status:503});})());return;
 }
 if(u.origin===root.origin&&files.has(u.pathname)){
  event.respondWith((async()=>{const c=await caches.open(CACHE);const exact=await c.match(req.url);if(exact)return exact;try{const res=await fetch(req);if(res.ok){await c.put(req.url,res.clone());return res;}}catch{}return (await c.match(canonical(u)))||new Response('Offline asset unavailable',{status:503});})());return;
 }
 const identity=assetIdentity(u.href);if(identity){event.respondWith((async()=>{
  // Never cache auth, database, API responses, or arbitrary signed objects. Only explicitly prepared assets.
  const r=await validRecord();if(r?.assetKeys?.includes(identity)){const c=await caches.open(r.cacheName),hit=await c.match(privateCacheKey(identity,root.origin));if(hit)return hit;}
  return fetch(req);
 })());}
});
