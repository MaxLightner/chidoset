import {STATIC_VERSION} from './offline-files.js?v=20261221layout1';
import {assetIdentity,privateCacheKey,ownerKey,getDevice,readRecord,writeRecord,validRecord,verifyOfflineGrant,clearOffline,PRIVATE_PREFIX,cacheCatalogSnapshot,cacheMaterialSnapshot} from './offline-store.js?v=20261217pick2';
import {SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY} from './backend-config.js';
import {registerCloudProducts,registerCloudMaterials,registerSyncManifest,cloudProductList,cloudProductInfoList,listCloudMaterialFamilies,showroomProducts,catalogAssetURL,getAssetSyncHash} from './cloud-product-registry.js';
import {supabase,getMembership,loadCompanySets,loadDemoLibrary,loadUnifiedCatalogV3} from './chido-cloud.js';
let installPrompt=null,preparing=null,registration=null,workerUpdateCheck=0,workerReg=null,manualUpdate=null;
const onHome=()=>!location.hash||location.hash==='#welcome'||location.hash==='#access';
const previousController=navigator.serviceWorker?.controller||null;
let reloading=false;
function reloadOnHome(){if(!reloading&&onHome()&&!document.hidden&&!preparing){reloading=true;location.reload();}}
navigator.serviceWorker?.addEventListener('controllerchange',()=>{if(previousController&&navigator.serviceWorker.controller!==previousController)reloadOnHome();});
const safeToActivate=()=>onHome()&&!document.hidden&&!preparing;
let checkLabel='';
function showCheck(label){
 checkLabel=label;
 window.dispatchEvent(new Event('chido-check-status'));
}
async function serverVersion(){
 const url=new URL('./offline-files.js',location.href);
 url.searchParams.set('release-check',String(Date.now()));
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 let response;try{response=await fetch(url,{cache:'no-store',signal:controller.signal});}finally{clearTimeout(timer);}
 const version=response.ok&&(await response.text()).match(/export\s+const\s+STATIC_VERSION\s*=\s*['"]([\w.-]+)['"]/);
 if(!version)throw Error('نسخهٔ سرور مشخص نشد. دوباره سینک کنید.');
 return version[1];
}
window.setInterval(()=>{if(onHome())checkWorkerUpdate();},300000);
function checkWorkerUpdate(force=false){
 if(location.pathname.replace(/\/$/,'')==='/demo')return;
 if(navigator.onLine===false||document.hidden)return;
 if(previousController&&navigator.serviceWorker?.controller&&navigator.serviceWorker.controller!==previousController){reloadOnHome();return;}
 if(!force&&!workerReg?.waiting&&Date.now()-workerUpdateCheck<300000)return;
 void updateChido({force}).catch(error=>console.warn('CHIDO sync deferred',error));
}
window.addEventListener('online',()=>checkWorkerUpdate(true));
window.addEventListener('focus',()=>checkWorkerUpdate());
window.addEventListener('hashchange',()=>{if(onHome()){if(previousController&&navigator.serviceWorker?.controller!==previousController)reloadOnHome();else checkWorkerUpdate();}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkWorkerUpdate();});
function trackWorker(reg){
 workerReg=reg;
 const changed=()=>{window.dispatchEvent(new Event('chido-worker-change'));if(reg.waiting&&safeToActivate())queueMicrotask(()=>checkWorkerUpdate());};
 reg.addEventListener('updatefound',()=>{reg.installing?.addEventListener('statechange',changed);changed();});
 reg.installing?.addEventListener('statechange',changed);
 queueMicrotask(()=>checkWorkerUpdate(true));return reg;
}
function awaitInstall(reg){
 const worker=reg.installing;if(!worker)return Promise.resolve();
 return new Promise((resolve,reject)=>{
  let timer;
  const finish=error=>{clearTimeout(timer);worker.removeEventListener('statechange',changed);error?reject(error):resolve();};
  const changed=()=>{if(['installed','activated'].includes(worker.state))finish();else if(worker.state==='redundant')finish(Error('سینک کامل نشد؛ نسخه فعلی محفوظ است.'));};
  timer=setTimeout(()=>finish(Error('اتصال به سرور کامل نشد؛ دوباره سینک کنید.')),180000);
  worker.addEventListener('statechange',changed);changed();
 });
}
async function applyWorkerUpdate(reg){
 const worker=reg.waiting;if(!worker||!safeToActivate())return false;
 return new Promise((resolve,reject)=>{
  const channel=new MessageChannel();let timer;
  const finish=error=>{clearTimeout(timer);channel.port1.close();navigator.serviceWorker.removeEventListener('controllerchange',reload);error?reject(error):resolve(true);};
  const reload=()=>{finish();reloadOnHome();};
  navigator.serviceWorker.addEventListener('controllerchange',reload,{once:true});
  timer=setTimeout(()=>finish(Error('سینک هنوز فعال نشده است.')),20000);
  channel.port1.onmessage=e=>{if(!e.data?.ok)finish(Error('برای سینک، پنجره‌های دیگر چیدو را ببندید.'));};
  try{worker.postMessage({type:'CHIDO_ACTIVATE_UPDATE'},[channel.port2]);}catch(error){finish(error);}
 });
}
export function updateChido({force=false}={}){
 if(manualUpdate)return manualUpdate;
 manualUpdate=(async()=>{
  showCheck('در حال بررسی نسخهٔ برنامه…');
  if(navigator.onLine===false)throw Error('آفلاین هستید. با اتصال اینترنت نسخه بررسی می‌شود.');
  workerUpdateCheck=Date.now();
  let reg=await startWorker();
  const remote=await serverVersion();
  if(remote!==STATIC_VERSION||reg.installing||reg.waiting)showCheck('دریافت نسخهٔ '+remote+'…');
  if(remote!==STATIC_VERSION&&!reg.waiting&&!reg.installing&&navigator.serviceWorker?.register){
   // Use the server's release-qualified URL first, rather than the CDN's cached stable worker URL.
   reg=await navigator.serviceWorker.register('./chido-sw.js?release='+encodeURIComponent(remote),{type:'module',scope:'./',updateViaCache:'none'});
  }
  if(!reg.waiting&&!reg.installing&&(force||remote!==STATIC_VERSION)){
   let timer;
   try{await Promise.race([reg.update(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('بررسی نسخه طول کشید. دوباره سینک کنید.')),30000);})]);}
   finally{clearTimeout(timer);}
  }
  if(remote!==STATIC_VERSION&&!reg.waiting&&!reg.installing&&navigator.serviceWorker?.register&&navigator.serviceWorker.controller===previousController){
   // A CDN may still serve unchanged bytes at the worker's stable URL.
   reg=await navigator.serviceWorker.register('./chido-sw.js?release='+encodeURIComponent(remote),{type:'module',scope:'./',updateViaCache:'none'});
  }
  if(reg.installing)await awaitInstall(reg);
  if(reg.waiting){
   if(safeToActivate()){await applyWorkerUpdate(reg);return 'updated';}
   showCheck('نسخهٔ جدید آماده است. پس از پایان کار در صفحهٔ اصلی فعال می‌شود.');return 'pending';
  }
  if(previousController&&navigator.serviceWorker.controller!==previousController){
   if(!safeToActivate()){showCheck('نسخهٔ جدید با بازگشت به صفحهٔ اصلی فعال می‌شود.');return 'pending';}
   reloadOnHome();return 'updated';
  }
  if(remote!==STATIC_VERSION)throw Error('نسخهٔ '+remote+' روی سرور است. نصب هنوز تأیید نشده، دوباره سینک کنید.');
  await shellReady();
  showCheck('نسخهٔ '+STATIC_VERSION+' به‌روز است.');return 'current';
 })().catch(error=>{
  showCheck(error.name==='TimeoutError'?'سرور پاسخ نداد. نسخهٔ قبلی محفوظ است.':error.message||'بررسی نسخه انجام نشد.');
  throw error;
 }).finally(()=>{manualUpdate=null;});
 return manualUpdate;
}
const notify=()=>window.dispatchEvent(new Event('chido-install-change'));
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;notify();});
window.addEventListener('appinstalled',()=>{installPrompt=null;notify();});
export const installed=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
export async function installChido(){
 if(installed())return 'چیدو نصب شده است.';
 if(!installPrompt)return 'در Chrome از منوی سه‌نقطه گزینه «نصب برنامه» یا «افزودن به صفحه اصلی» را انتخاب کن.';
 const p=installPrompt;installPrompt=null;await p.prompt();const result=await p.userChoice;notify();return result.outcome==='accepted'?'چیدو به صفحه اصلی اضافه شد.':'نصب لغو شد.';
}
export function startWorker(){
 if(!('serviceWorker' in navigator)||!isSecureContext)return Promise.reject(Error('مرورگر از نصب آفلاین پشتیبانی نمی‌کند.'));
 if(!registration)registration=navigator.serviceWorker.getRegistration('./').then(reg=>reg?.active?reg:navigator.serviceWorker.register('./chido-sw.js?release='+encodeURIComponent(STATIC_VERSION),{type:'module',scope:'./',updateViaCache:'none'})).then(trackWorker).catch(error=>{registration=null;throw error;});
 return registration;
}
void startWorker().catch(error=>console.warn('CHIDO offline shell unavailable',error));
async function shellReady(){
 await startWorker();
 const reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('دریافت فایل‌های برنامه کامل نشد.')),120000))]);
 const worker=reg.active;if(!worker)throw Error('فایل‌های برنامه هنوز آماده نیستند.');
 const result=await new Promise((resolve,reject)=>{const channel=new MessageChannel(),timer=setTimeout(()=>reject(Error('آماده‌سازی برنامه کامل نشد.')),15000);channel.port1.onmessage=e=>{clearTimeout(timer);resolve(e.data);};worker.postMessage({type:'CHIDO_OFFLINE_STATUS'},[channel.port2]);});
 if(!result.ready||result.version!==STATIC_VERSION)throw Error('نسخه برنامه هنوز برای کار آفلاین آماده نشده؛ صفحه را یک‌بار باز کن.');
}
export function restoreCatalog(record){
 const c=record.catalog;
 registerSyncManifest(c.unified.manifestRows||[]);
 const companyId=record.owner?.split(':')[0],companyCode=record.lease?.membership?.company?.code;
 const sets=(c.sets||[]).filter(s=>!s.company_id||s.company_id===companyId||s.catalog_scope==='general');
 // The unified records are authoritative. Nested set records only fill a
 // missing product, and never replace the same product's canonical revision.
 const byIndex=new Map();
 for(const p of [...sets.flatMap(s=>s.products||[]),...(c.unified.products||[])])byIndex.set(Number(p.catalog_index),p);
 const rows=showroomProducts([...byIndex.values()],{companyId,companyCode,sets});
 registerCloudProducts(rows,{unified:true});
 registerCloudMaterials(c.unified.materials||[],{owner:record.owner});
 return {sets,demo:[],indexes:rows.map(p=>Number(p.catalog_index))};
}
async function leaseFor(member){
 const {data,error}=await supabase.auth.getSession();if(error||!data.session?.access_token)throw Error('برای فعال‌سازی آفلاین یک‌بار وارد حساب شو.');
 const response=await fetch(SUPABASE_URL+'/functions/v1/chido-offline-lease',{method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({device:getDevice()}),cache:'no-store'});
 if(!response.ok){const error=new Error(response.status===403?'مجوز یا اشتراک این حساب برای استفاده آفلاین معتبر نیست.':'اعتبارسنجی آفلاین انجام نشد.');error.status=response.status;throw error;}
 const grant=await response.json(),lease=await verifyOfflineGrant(grant,{device:getDevice()});
 if(!lease||ownerKey(lease.membership)!==ownerKey(member))throw Error('مجوز آفلاین معتبر نیست.');
 return {grant,lease};
}
// Only catalog metadata and the device lease are prepared. Model and material
// bytes enter the account-scoped cache on actual use, never by bulk download.
export function catalogAssetKeys({sets=[],unified={}}){
 const keys=new Set();const add=value=>{const key=assetIdentity(value);if(key)keys.add(key);};
 const rows=new Map([...sets.flatMap(s=>s.products||[]),...(unified.products||[])].map(p=>[Number(p.catalog_index),p]));
 for(const p of rows.values()){
  const path=p.live_glb_path||p.asset_path,thumb=p.live_thumb_path||p.thumbnail_path;
  add(catalogAssetURL(p.asset_url,path,p.glb_hash||getAssetSyncHash(path)));
  add(catalogAssetURL(p.thumbnail_url,thumb,getAssetSyncHash(thumb)));
 }
 return [...keys];
}
export function materialAssetKeys(){
 const keys=new Set();const add=value=>{const key=assetIdentity(value);if(key)keys.add(key);};
 for(const f of listCloudMaterialFamilies()){add(f.paletteUrl);add(f.normalUrl);add(f.roughnessUrl);for(const s of f.swatches||[]){add(s.albedoUrl);add(s.thumbUrl);}}
 return [...keys];
}
export async function offlineStatus(member){
 const r=await validRecord(undefined,getDevice());return r&&ownerKey(member)===r.owner?r:null;
}
// A catalogue refresh and an offline preparation publish the same snapshot.
export async function persistAuthorizedCatalog(member,catalog,startedAt=Date.now()){
 const owner=ownerKey(member);if(!owner||localStorage.getItem('chido-auth-v1-remember')==='no')return null;
 const previous=await readRecord().catch(()=>null);
 const existing=await validRecord(previous,getDevice());
 const keys=catalogAssetKeys(catalog),materialKeys=materialAssetKeys();
 if(existing?.owner===owner&&existing.lease.expiresAt-Date.now()>7*86400000){
  await cacheCatalogSnapshot(owner,catalog,keys,{startedAt,materialKeys});
  if(Array.isArray(catalog.unified.materials))await cacheMaterialSnapshot(owner,catalog.unified.materials,materialKeys,startedAt);
  return validRecord(undefined,getDevice());
 }
 const {grant,lease}=await leaseFor(member);
 const confirmed=await getMembership({offlineAware:true});
 if(ownerKey(confirmed)!==owner)throw Error('حساب در زمان آماده‌سازی تغییر کرده است.');
 const latest=await readRecord().catch(()=>null);
 if(latest&&latest.owner!==owner)await clearOffline();
 const old=latest?.owner===owner?latest:previous?.owner===owner?previous:null;
 const newer=Number(old?.catalogFetchedAt||0)>startedAt;
 const merged=newer?old.catalog:{...catalog,unified:{...catalog.unified,materials:catalog.unified.materials??old?.catalog?.unified?.materials??[]}};
 const record={ready:true,owner,device:getDevice(),grant,lastSeen:Date.now(),cacheName:old?.cacheName?.startsWith(PRIVATE_PREFIX+owner+'-')?old.cacheName:PRIVATE_PREFIX+owner+'-'+crypto.randomUUID(),productKeys:newer?(old.productKeys||old.assetKeys):keys,materialKeys:old?.materialKeys||materialKeys,assetKeys:newer?old.assetKeys:[...new Set([...keys,...(old?.materialKeys||materialKeys)])],catalog:merged,catalogFetchedAt:newer?old.catalogFetchedAt:startedAt};
 await writeRecord(record);return {...record,lease};
}
export function prepareOffline(member,progress=()=>{}){
 if(preparing)return preparing;
 preparing=(async()=>{
  if(navigator.onLine===false)throw Error('برای دریافت مجوز اولیه به اینترنت نیاز است.');
  const startedAt=Date.now();
  const current=await getMembership({offlineAware:true});
  if(!current||ownerKey(current)!==ownerKey(member))throw Error('حساب فعال نیست.');
  try{await navigator.storage?.persist?.();}catch{}
  progress('در حال دریافت فهرست محصولات و کالیته‌ها…');
  const sets=await loadCompanySets(current.company_id,{register:false,includeGeneral:true}),demo=[];
  const unified=await loadUnifiedCatalogV3({membership:current,sets,includeMaterials:false});
  const record=await persistAuthorizedCatalog(current,{sets,demo,unified},startedAt);
  if(!record)throw Error('برای استفاده آفلاین، با گزینه «مرا به خاطر بسپار» وارد شو.');
  void shellReady().catch(error=>console.warn('CHIDO shell is not yet installed',error));
  return record;
 })().finally(()=>{preparing=null;if(safeToActivate()&&(workerReg?.waiting||(previousController&&navigator.serviceWorker?.controller!==previousController)))queueMicrotask(()=>checkWorkerUpdate());});
 return preparing;
}
export function mountOfflineTools(host,member,{onReady=()=>{},onMessage=()=>{},onPrepare=null}={}){
 const panel=document.createElement('div');panel.className='chido-offline-tools';
 const update=document.createElement('button');update.type='button';update.className='offline-install chido-sync';update.textContent='↻ به‌روزرسانی برنامه';update.title='به‌روزرسانی نسخه نصب‌شده · '+STATIC_VERSION;update.setAttribute('aria-label','به‌روزرسانی برنامه');panel.append(update);
 const version=document.createElement('small');version.className='chido-release-label';version.textContent='نسخه '+STATIC_VERSION;panel.append(version);
 const check=document.createElement('small');check.className='offline-update-status';check.setAttribute('role','status');panel.append(check);
 const showUpdate=()=>{const pwa=installed();panel.hidden=!pwa&&!installPrompt;update.hidden=!pwa;version.hidden=!pwa||(checkLabel.includes(STATIC_VERSION)&&checkLabel.includes('به‌روز است'));check.textContent=checkLabel;check.hidden=!pwa||!checkLabel;update.textContent=update.disabled?'بررسی…':'↻ به‌روزرسانی برنامه';};
 const listeners=new AbortController();const observer=new MutationObserver(()=>{if(!panel.isConnected){listeners.abort();observer.disconnect();}});
 window.addEventListener('chido-check-status',showUpdate,{signal:listeners.signal});
 showUpdate();window.addEventListener('chido-worker-change',showUpdate,{signal:listeners.signal});window.addEventListener('chido-install-change',showUpdate,{signal:listeners.signal});
 update.onclick=async()=>{if(update.disabled)return;update.disabled=true;showUpdate();try{await updateChido({force:true});if(member)window.dispatchEvent(new Event('chido-catalog-sync'));}catch{onMessage(checkLabel);}finally{update.disabled=false;showUpdate();}};
 const install=document.createElement('button');install.type='button';install.className='offline-install';install.textContent='＋ نصب چیدو روی گوشی';panel.append(install);
 const updateInstall=()=>{install.hidden=installed()||!installPrompt;showUpdate();};updateInstall();window.addEventListener('chido-install-change',updateInstall,{signal:listeners.signal});install.onclick=async()=>{if(installPrompt)onMessage(await installChido());updateInstall();};
 if(member){
  const prepare=document.createElement('button');prepare.type='button';prepare.className='offline-prepare';prepare.textContent='فعال‌سازی آفلاین';const status=document.createElement('small');status.textContent='در حال بررسی حافظه…';panel.append(prepare,status);const showOfflineControls=()=>{prepare.hidden=status.hidden=!installed();};showOfflineControls();window.addEventListener('chido-install-change',showOfflineControls,{signal:listeners.signal});
  const show=record=>{if(!panel.isConnected)return;status.textContent=record?'✓ استفاده آفلاین از فایل‌های دریافت‌شده تا '+new Date(record.lease.expiresAt).toLocaleDateString('fa-IR'):'هنوز برای کار آفلاین آماده نیست';prepare.textContent=record?'به‌روزرسانی آفلاین':'آماده‌سازی آفلاین';prepare.disabled=navigator.onLine===false;};
  void offlineStatus(member).then(show);
  prepare.onclick=async()=>{if(!panel.isConnected)return;prepare.disabled=true;try{const r=onPrepare?await onPrepare():await prepareOffline(member,message=>{if(panel.isConnected)status.textContent=message;});if(!r)throw Error('اطلاعات آفلاین هنوز ثبت نشده است.');show(r);onReady(r);onMessage('مجوز آفلاین فعال شد؛ فایل‌ها هنگام استفاده دریافت می‌شوند.');}catch(error){status.textContent=error.message||'آماده‌سازی انجام نشد.';prepare.disabled=false;}};
 }
 host.append(panel);observer.observe(document.body,{childList:true,subtree:true});
}


