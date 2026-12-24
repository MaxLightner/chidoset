import {STATIC_VERSION,STATIC_FILES,STATIC_HASHES} from './offline-files.js?v=20261224layoutfix1';
import {assetIdentity,privateCacheKey,validRecord} from './offline-store.js?v=20261217pick2';
// Include the release in the worker entry so installed clients also detect CSS-only changes.
// 20261224-layout-fix1
const CACHE='chido-app-'+STATIC_VERSION,root=new URL('./',self.location.href),files=new Set(STATIC_FILES.map(p=>new URL(p,root).pathname));
const canonical=u=>new URL(u.pathname,u.origin).href;
const EXPECTED_VERSION='20261224-layout-fix1';
if(STATIC_VERSION!==EXPECTED_VERSION)throw Error('Inconsistent release manifest');
function timeoutFetch(input,options,ms){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms);
 return fetch(input,Object.assign({},options,{signal:controller.signal})).finally(()=>clearTimeout(timer));
}
async function verified(path,response){
 if(!response||!response.ok)return false;
 if(path==='offline-files.js'){
  const body=await response.clone().text();
  return body.includes("STATIC_VERSION='"+STATIC_VERSION+"'")&&
   body.includes('STATIC_HASHES='+JSON.stringify(STATIC_HASHES));
 }
 const expected=STATIC_HASHES[path];if(!expected)return false;
 const bytes=await response.clone().arrayBuffer();
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')===expected;
}
const marker=new URL('__chido_release_verified__',root).href;
const PIN_CACHE='chido-client-releases-v1';
const pinKey=id=>new URL('__chido_client_release__/'+encodeURIComponent(id),root).href;
async function pin(id,release){if(id)await (await caches.open(PIN_CACHE)).put(pinKey(id),new Response(release));}
async function pinned(id){if(!id)return null;const value=await (await caches.open(PIN_CACHE)).match(pinKey(id));return value?await value.text():null;}
// Stage a complete version; never overwrite the previous working app on a failed download.
async function fetchStatic(path,url,previous=null){
 if(previous&&await verified(path,previous))return previous;
 let failure;
 for(let attempt=0;attempt<3;attempt++){
  try{
   const download=new URL(url.href);
   download.searchParams.set('release',STATIC_VERSION);
   download.searchParams.set('attempt',String(attempt));
   const res=await timeoutFetch(download.href,{cache:'no-store'},30000);
   if(!res.ok)throw Error('HTTP '+res.status+' for '+path);
   if(!await verified(path,res))throw Error('Version mismatch for '+path);
   return res;
  }catch(error){failure=error;if(attempt<2)await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));}
 }
 throw failure;
}
async function fill(){
 const cache=await caches.open(CACHE),paths=STATIC_FILES.slice();
 if(await cache.match(marker)){
  const keys=new Set((await cache.keys()).map(k=>k.url));
  if(paths.every(p=>keys.has(new URL(p,root).href)))return;
 }
 await cache.delete(marker);
 const oldNames=(await caches.keys()).filter(n=>n.startsWith('chido-app-')&&n!==CACHE);
 const prior=oldNames.length?await caches.open(oldNames[oldNames.length-1]):null;
 let failure=null;
 await Promise.all(Array.from({length:6},async()=>{while(paths.length&&!failure){
  const path=paths.shift(),url=new URL(path,root);
  try{
   const old=await cache.match(url.href)||(prior?await prior.match(url.href):null);
   const res=await fetchStatic(path,url,old);
   await cache.put(url.href,res);
  }catch(error){failure=error;}
 }}));
 if(failure){await caches.delete(CACHE);throw failure;}
 await cache.put(marker,new Response(STATIC_VERSION));
}
const appPath=new URL('index.html',root).pathname;
// Include the app subdomain root, where Cloudflare serves the same entry point.
const isEmbeddedScan=u=>u.origin===root.origin&&u.pathname===new URL('scanner/index.html',root).pathname&&u.searchParams.get('embed')==='1';
const isApp=u=>u.origin===root.origin&&(u.pathname===appPath||(u.hostname==='app.chidoset.ir'&&u.pathname===root.pathname));
const homeClient=c=>{const u=new URL(c.url);return isApp(u)&&(!u.hash||u.hash==='#welcome'||u.hash==='#access');};
const appClients=async()=> (await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(c=>isApp(new URL(c.url)));

self.addEventListener('install',e=>e.waitUntil((async()=>{
 await fill();
 // Older app shells may have no auto-update UI at all. Activate in a safe
 // home-only session without depending on code cached in that old shell.
 // Existing open scenes retain their pinned, verified release. New navigations use the new release.
 await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 const older=(await caches.keys()).filter(name=>name.startsWith('chido-app-')&&name!==CACHE);
 const previous=older.length?older[older.length-1]:null;
 const existing=await appClients(),live=new Set(existing.map(client=>client.id)),needed=new Set();
 // Persist pins across worker termination/restart, not just in worker memory.
 for(const client of existing){
  const old=await pinned(client.id);
  const selected=old&&older.includes(old)?old:previous;
  if(selected){await pin(client.id,selected);needed.add(selected);}
 }
 const pins=await caches.open(PIN_CACHE);
 for(const key of await pins.keys()){
  const id=decodeURIComponent(new URL(key.url).pathname.split('/').pop());
  if(!live.has(id))await pins.delete(key);
 }
 if(previous)needed.add(previous); // rollback safety, even with no open app
 for(const name of older)if(!needed.has(name)){
  try{
   const prior=await caches.open(name),assets=await caches.open('chido-public-assets-v1');
   for(const key of await prior.keys()){
    const url=new URL(key.url);
    if(!files.has(url.pathname)&&/\/assets\/(chido|library)\//.test(url.pathname)){
     const existing=await assets.match(key);
     if(!existing){const response=await prior.match(key);if(response)await assets.put(key,response);}
    }
   }
  }catch(error){console.warn('Prior asset cache migration failed',error);}
  await caches.delete(name);
 }
 await self.clients.claim();
 // The page reloads on controllerchange. Never wait for navigation inside activation.
})()));
self.addEventListener('message',e=>{
 if(e.data?.type==='CHIDO_ACTIVATE_UPDATE'){e.waitUntil((async()=>{
  e.ports[0]?.postMessage({ok:true});await self.skipWaiting();
 })());return;}
 if(e.data?.type==='CHIDO_OFFLINE_STATUS'){e.waitUntil((async()=>{const c=await caches.open(CACHE),keys=await c.keys();e.ports[0]?.postMessage({ready:!!(await c.match(marker))&&STATIC_FILES.every(p=>keys.some(k=>k.url===new URL(p,root).href)),version:STATIC_VERSION});})());}
});
// The application is a coherent installed release; live data uses the network on demand.
// Do not write fresh network responses into the staged release cache.
async function releaseFile(req,key,htmlAllowed,selected=CACHE){
 const cache=await caches.open(selected),cached=await cache.match(key);
 if(cached)return cached;
 // A missing current-release file can be repaired only with bytes matching its digest.
 // Previous releases never substitute a newer network resource.
 if(selected===CACHE){
  const path=new URL(key).pathname.slice(root.pathname.length);
  if(STATIC_FILES.includes(path)){
   try{const restored=await fetchStatic(path,new URL(key));await cache.put(key,restored.clone());return restored;}catch(error){console.warn('Release repair deferred',error);}
  }
 }
 return new Response(htmlAllowed?'Chido release needs repair':'Chido release asset unavailable',{status:503});
}
async function appClient(event){
 if(!event.clientId)return false;
 try{const client=await self.clients.get(event.clientId);return !!client&&(isApp(new URL(client.url))||isEmbeddedScan(new URL(client.url)));}catch{return false;}
}
function scoped(event,handler){
 event.respondWith((async()=>await appClient(event)?handler():fetch(event.request))());
}
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;const u=new URL(req.url);
 if(u.origin===root.origin&&u.pathname.startsWith(new URL('website/',root).pathname))return;
 if(u.origin===root.origin&&req.mode==='navigate'){
  if(isEmbeddedScan(u)){
   event.respondWith((async()=>{const selected=await pinned(event.clientId)||CACHE;await pin(event.resultingClientId,selected);return releaseFile(req,canonical(u),true,selected);})());return;
  }
  if(!isApp(u))return;
  if(self.registration?.update)event.waitUntil(self.registration.update().catch(()=>{}));
  event.respondWith((async()=>{
   await pin(event.resultingClientId,CACHE);
   return releaseFile(req,new URL('index.html',root).href,true);
  })());return;
 }
 // No SW cache use for public website, login, admin or company clients.
 if(u.origin===root.origin&&u.pathname===new URL('offline-files.js',root).pathname&&u.searchParams.has('release-check'))return;
 if(u.origin===root.origin&&(files.has(u.pathname)||(/\.(?:m?js|css)$/.test(u.pathname)&&(!u.pathname.slice(root.pathname.length).includes('/')||u.pathname.startsWith(new URL('vendor/',root).pathname))))){
  scoped(event,async()=>releaseFile(req,canonical(u),u.pathname.endsWith('.html'),await pinned(event.clientId)||CACHE));return;
 }
 // Bundled product assets are demand-loaded too; keep their own versioned
 // cache separate from the small program shell.
 if(u.origin===root.origin&&/\/assets\/(chido|library)\//.test(u.pathname)){
  scoped(event,async()=>{
   const cache=await caches.open('chido-public-assets-v1'),key=u.href;
   const cached=await cache.match(key);if(cached&&u.searchParams.has('v'))return cached;
   try{const response=await timeoutFetch(req,{cache:'no-cache'},15000);
    if(response.ok&&!/text\/html/i.test(response.headers.get('Content-Type')||'')){await cache.put(key,response.clone()).catch(()=>{});return response;}
    if(response.status<500)return response;
   }catch{}
   return cached||new Response('Internet required to download this asset',{status:503});
  });return;
 }
 const identity=assetIdentity(u.href);
 if(identity){scoped(event,async()=>{
  const r=await validRecord().catch(()=>null);
  // The signed device lease and current account catalog remain the security
  // boundary. The catalog lists eligible assets, not required downloads.
  if(!r?.assetKeys?.includes(identity))return fetch(req);
  const key=privateCacheKey(identity,root.origin);
  let cache=null,cached=null;try{cache=await caches.open(r.cacheName);cached=await cache.match(key);}catch{}
  if(cached&&u.searchParams.has('v'))return cached;
  try{
   const headers=new Headers(req.headers);if(cached?.headers.get('etag'))headers.set('If-None-Match',cached.headers.get('etag'));
   const response=await timeoutFetch(req,{headers,cache:'no-cache'},20000);
   if(response.status===304&&cached)return cached;
   if(response.ok&&!/text\/html/i.test(response.headers.get('content-type')||'')){
    const current=await validRecord().catch(()=>null);
    if(cache&&current?.owner===r.owner&&current.cacheName===r.cacheName&&current.assetKeys?.includes(identity))await cache.put(key,response.clone()).catch(()=>{});
    return response;
   }
   if(response.status<500&&response.status!==408&&response.status!==429)return response;
   return cached||response;
  }catch{
   return cached||new Response('Internet required to download this asset',{status:503});
  }
 });}
});


