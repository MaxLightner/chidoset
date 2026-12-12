import {STATIC_VERSION,STATIC_FILES,STATIC_DELTA} from './offline-files.js?v=20261212sets17';
import {assetIdentity,privateCacheKey,validRecord} from './offline-store.js';
// Include the release in the worker entry so installed clients also detect CSS-only changes.
// 20261212-sets17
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
let autoActivate=false;
self.addEventListener('install',e=>e.waitUntil((async()=>{
 await fill();
 // Older app shells may have no auto-update UI at all. Activate in a safe
 // home-only session without depending on code cached in that old shell.
 const windows=await appClients();
 if(windows.every(homeClient)){autoActivate=!!self.registration.active;await self.skipWaiting();}
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith('chido-app-')&&name!==CACHE)await caches.delete(name);
 await self.clients.claim();
 if(autoActivate){for(const client of await appClients())if(homeClient(client))try{await client.navigate(client.url);}catch{}}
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
 const identity=assetIdentity(u.href);
 if(identity){event.respondWith((async()=>{
  // Never cache auth, database, API responses, or arbitrary signed objects.
  // Only a valid, explicitly prepared offline grant can authorize cached private assets.
  const r=await validRecord().catch(()=>null);
  if(!r?.assetKeys?.includes(identity))return fetch(req);
  const cached=await (await caches.open(r.cacheName)).match(privateCacheKey(identity,root.origin));
  // Versioned private assets can be reused safely under the signed offline lease.
  if(cached&&u.searchParams.has('v'))return cached;
  // For unversioned private GLBs revalidate the stored bytes before downloading again.
  if(cached&&/\.glb$/i.test(u.pathname)&&cached.headers.get('etag')){
   const headers=new Headers(req.headers);headers.set('If-None-Match',cached.headers.get('etag'));
   try{
    const response=await fetch(new Request(req,{headers,cache:'no-store',signal:AbortSignal.timeout(6500)}));
    if(response.status===304||response.status>=500)return cached;
    if(response.status===200&&!/text\/html/i.test(response.headers.get('content-type')||'')){
     await (await caches.open(r.cacheName)).put(privateCacheKey(identity,root.origin),response.clone()).catch(()=>{});
    }
    return response;
   }catch{return networkFirst(req,async()=>cached,{htmlAllowed:false,timeout:6500});}
  }
  return networkFirst(req,async()=>cached,{htmlAllowed:false,timeout:6500});
 })());}
});
