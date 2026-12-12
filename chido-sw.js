import {STATIC_VERSION,STATIC_FILES,STATIC_DELTA} from './offline-files.js?v=20261213catalog26';
import {assetIdentity,privateCacheKey,validRecord} from './offline-store.js';
// Include the release in the worker entry so installed clients also detect CSS-only changes.
// 20261213-catalog26
const CACHE='chido-app-'+STATIC_VERSION,root=new URL('./',self.location.href),files=new Set(STATIC_FILES.map(p=>new URL(p,root).pathname));
const canonical=u=>new URL(u.pathname,u.origin).href;
// Stage a complete version; never overwrite the previous working app on a failed download.
async function fetchStatic(path,url,previous=null){
 let failure;
 for(let attempt=0;attempt<3;attempt++){
  try{
   const etag=previous?.headers.get('ETag');
   // Cache under the stable key but request the files of this specific release.
   const download=new URL(url.href);
   if(!previous && /\.(?:js|css|html|webmanifest)$/.test(path))download.searchParams.set('release',STATIC_VERSION);
   const res=await fetch(download.href,{cache:'no-store',headers:etag?{'If-None-Match':etag}:{},signal:AbortSignal.timeout(30000)});
   if(res.status===304&&previous)return previous;
   if(!res.ok)throw Error('HTTP '+res.status+' for '+path);
   if(!path.endsWith('.html')&&/text\/html/i.test(res.headers.get('Content-Type')||''))throw Error('Unexpected HTML for '+path);
   return res;
  }catch(error){failure=error;if(attempt<2)await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));}
 }
 throw failure;
}
async function fill(){
 const cache=await caches.open(CACHE),paths=[...STATIC_FILES];
 const existing=new Set((await cache.keys()).map(k=>k.url));
 if(paths.every(p=>existing.has(new URL(p,root).href)))return;
 // Copy known unchanged files from a completed predecessor without any network request.
 // Other releases use conditional requests where the server supplies an ETag.
 const oldNames=(await caches.keys()).filter(n=>n.startsWith('chido-app-')&&n!==CACHE);
 const known=STATIC_DELTA?.target===STATIC_VERSION?STATIC_DELTA.bases:{};
 const oldName=oldNames.find(n=>Object.hasOwn(known,n.slice('chido-app-'.length)))||oldNames.at(-1);
 const prior=oldName?await caches.open(oldName):null;
 const changed=oldName&&Object.hasOwn(known,oldName.slice('chido-app-'.length))?new Set(known[oldName.slice('chido-app-'.length)]):null;
 const results=await Promise.allSettled(Array.from({length:8},async()=>{while(paths.length){
  const path=paths.shift(),url=new URL(path,root),old=prior?await prior.match(url.href):null;
  // New/changed files must come from the server; only a declared unchanged file may be copied blindly.
  const res=old&&changed&&!changed.has(path)?old:await fetchStatic(path,url,changed?null:old);
  if(path==='offline-files.js'&&!(await res.clone().text()).includes("STATIC_VERSION='"+STATIC_VERSION+"'"))throw Error('Release changed during installation');
  await cache.put(url.href,res);
 }}));
 const failed=results.find(result=>result.status==='rejected');
 if(failed){await caches.delete(CACHE);throw failed.reason;}
}
const appPath=new URL('index.html',root).pathname;
// Include the app subdomain root, where Cloudflare serves the same entry point.
const isApp=u=>u.origin===root.origin&&(u.pathname===appPath||(u.hostname==='app.chidoset.ir'&&u.pathname===root.pathname));
const homeClient=c=>{const u=new URL(c.url);return isApp(u)&&(!u.hash||u.hash==='#welcome'||u.hash==='#access');};
const appClients=async()=> (await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(c=>isApp(new URL(c.url)));

self.addEventListener('install',e=>e.waitUntil((async()=>{
 await fill();
 // Older app shells may have no auto-update UI at all. Activate in a safe
 // home-only session without depending on code cached in that old shell.
 const windows=await appClients();
 if(windows.every(homeClient)){await self.skipWaiting();}
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith('chido-app-')&&name!==CACHE){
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
  const windows=await appClients();
  if(windows.some(c=>!homeClient(c))){e.ports[0]?.postMessage({ok:false});return;}
  e.ports[0]?.postMessage({ok:true});await self.skipWaiting();
 })());return;}
 if(e.data?.type==='CHIDO_OFFLINE_STATUS'){e.waitUntil((async()=>{const c=await caches.open(CACHE),keys=await c.keys();e.ports[0]?.postMessage({ready:STATIC_FILES.every(p=>keys.some(k=>k.url===new URL(p,root).href)),version:STATIC_VERSION});})());}
});
// The application is a coherent installed release; live data uses the network on demand.
// Do not write fresh network responses into the staged release cache.
async function networkFirst(req, fallback, {htmlAllowed=true,timeout=6500}={}){
 let response;
 try{
  response=await fetch(req,{cache:'no-cache',signal:AbortSignal.timeout(timeout)});
  if(response.ok&&(htmlAllowed||!/text\/html/i.test(response.headers.get('Content-Type')||'')))return response;
  // A real access denial or missing asset must not be hidden by an offline copy.
  if(!response.ok&&response.status<500&&response.status!==408&&response.status!==429)return response;
 }catch{}
 const cached=await fallback().catch(()=>null);
 return cached||response||new Response('Offline asset unavailable',{status:503});
}
async function releaseFile(req,key,htmlAllowed){
 // No server request for each JS module/model in a complete version.
 // Browser SW update lifecycle downloads the next release separately.
 const cached=await (await caches.open(CACHE)).match(key);
 return cached||networkFirst(req,async()=>null,{htmlAllowed});
}
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;const u=new URL(req.url);
 // The marketing website at / and /website/ must always go directly to its host.
 // The installed PWA starts at /index.html; never substitute it for the marketing site.
 if(u.origin===root.origin&&req.mode==='navigate'){
  if(!isApp(u))return;
  event.respondWith(releaseFile(req,new URL('index.html',root).href,true));return;
 }
 // Never satisfy the release probe from the installed shell.
 if(u.origin===root.origin&&u.pathname===new URL('offline-files.js',root).pathname&&u.searchParams.has('release-check'))return;
 if(u.origin===root.origin&&files.has(u.pathname)){
  event.respondWith(releaseFile(req,canonical(u),u.pathname.endsWith('.html')));return;
 }
 // Bundled product assets are demand-loaded too; keep their own versioned
 // cache separate from the small program shell.
 if(u.origin===root.origin&&/\/assets\/(chido|library)\//.test(u.pathname)){
  event.respondWith((async()=>{
   const cache=await caches.open('chido-public-assets-v1'),key=u.href;
   const cached=await cache.match(key);if(cached&&u.searchParams.has('v'))return cached;
   try{const response=await fetch(req,{cache:'no-cache',signal:AbortSignal.timeout(15000)});
    if(response.ok&&!/text\/html/i.test(response.headers.get('Content-Type')||'')){await cache.put(key,response.clone()).catch(()=>{});return response;}
    if(response.status<500)return response;
   }catch{}
   return cached||new Response('Internet required to download this asset',{status:503});
  })());return;
 }
 const identity=assetIdentity(u.href);
 if(identity){event.respondWith((async()=>{
  const r=await validRecord().catch(()=>null);
  // The signed device lease and current account catalog remain the security
  // boundary. The catalog lists eligible assets, not required downloads.
  if(!r?.assetKeys?.includes(identity))return fetch(req);
  const key=privateCacheKey(identity,root.origin);
  let cache=null,cached=null;try{cache=await caches.open(r.cacheName);cached=await cache.match(key);}catch{}
  if(cached&&u.searchParams.has('v'))return cached;
  try{
   const headers=new Headers(req.headers);if(cached?.headers.get('etag'))headers.set('If-None-Match',cached.headers.get('etag'));
   const response=await fetch(new Request(req,{headers,cache:'no-cache',signal:AbortSignal.timeout(20000)}));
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
 })());}
});
