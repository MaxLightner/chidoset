import {STATIC_VERSION} from './offline-files.js';
import {assetIdentity,privateCacheKey,ownerKey,getDevice,readRecord,writeRecord,validRecord,verifyOfflineGrant,clearOffline,PRIVATE_PREFIX} from './offline-store.js';
import {SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY} from './backend-config.js';
import {registerCloudProducts,registerCloudMaterials,registerSyncManifest,cloudProductList,cloudProductInfoList,listCloudMaterialFamilies} from './cloud-product-registry.js';
import {supabase,getMembership,loadCompanySets,loadDemoLibrary,loadUnifiedCatalogV3} from './chido-cloud.js';
let installPrompt=null,preparing=null,registration=null,workerUpdateCheck=0,workerReg=null;
function checkWorkerUpdate(){
 if(!workerReg||navigator.onLine===false||Date.now()-workerUpdateCheck<300000)return;
 workerUpdateCheck=Date.now();void workerReg.update().catch(()=>{});
}
window.addEventListener('online',checkWorkerUpdate);

function trackWorker(reg){
 workerReg=reg;const changed=()=>window.dispatchEvent(new Event('chido-worker-change'));
 reg.addEventListener('updatefound',()=>{reg.installing?.addEventListener('statechange',changed);changed();});
 changed();checkWorkerUpdate();return reg;
}
// Manual checks bypass the five-minute background throttle. Never clear user data.
let manualUpdate=null;
function awaitInstall(reg,progress){
 const worker=reg.installing;if(!worker)return Promise.resolve();
 return new Promise((resolve,reject)=>{
  let timer;
  const finish=error=>{clearTimeout(timer);worker.removeEventListener('statechange',changed);error?reject(error):resolve();};
  const changed=()=>{if(['installed','activated'].includes(worker.state))finish();else if(worker.state==='redundant')finish(Error('دریافت نسخه کامل نشد؛ نسخه فعلی محفوظ است.'));};
  timer=setTimeout(()=>finish(Error('دریافت هنوز کامل نشده است؛ بعداً دوباره بررسی کنید.')),180000);
  worker.addEventListener('statechange',changed);progress('در حال دریافت نسخه جدید…');changed();
 });
}
async function applyWorkerUpdate(reg,progress){
 const worker=reg.waiting;if(!worker)return;
 if(!confirm('نسخه جدید آماده است. برنامه به‌روزرسانی و دوباره باز شود؟'))return;
 progress('در حال فعال‌سازی نسخه جدید…');
 await new Promise((resolve,reject)=>{
  const channel=new MessageChannel();let timer;
  const finish=error=>{clearTimeout(timer);channel.port1.close();navigator.serviceWorker.removeEventListener('controllerchange',reload);error?reject(error):resolve();};
  const reload=()=>{finish();location.reload();};
  navigator.serviceWorker.addEventListener('controllerchange',reload,{once:true});
  timer=setTimeout(()=>finish(Error('فعال‌سازی هنوز کامل نشده است؛ برنامه را ببندید و دوباره باز کنید.')),20000);
  channel.port1.onmessage=e=>{if(!e.data?.ok)finish(Error('ابتدا پنجره‌های دیگر چیدو را ببندید.'));};
  try{worker.postMessage({type:'CHIDO_ACTIVATE_UPDATE'},[channel.port2]);}catch(error){finish(error);}
 });
}
export function updateChido(progress=()=>{}){
 if(manualUpdate)return manualUpdate;
 manualUpdate=(async()=>{
  if(navigator.onLine===false)throw Error('برای به‌روزرسانی برنامه به اینترنت نیاز است.');
  const reg=await startWorker();
  const report=e=>{if(e.source!==reg.installing&&e.source!==reg.waiting)return;const d=e.data;if(d?.type==='CHIDO_UPDATE_PROGRESS'&&Number.isFinite(d.done)&&d.total>0)progress('در حال دریافت نسخه جدید: '+Math.floor(100*d.done/d.total).toLocaleString('fa-IR')+'٪');};
  navigator.serviceWorker.addEventListener('message',report);
  try{
   progress('در حال بررسی نسخه جدید…');
   if(!reg.waiting&&!reg.installing){workerUpdateCheck=Date.now();await reg.update();}
   if(reg.installing)await awaitInstall(reg,progress);
   if(reg.waiting){await applyWorkerUpdate(reg,progress);return;}
   progress('نسخه جدیدی پیدا نشد.');
  }finally{navigator.serviceWorker.removeEventListener('message',report);}
 })().finally(()=>{manualUpdate=null;});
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
 if(!registration)registration=navigator.serviceWorker.register('./chido-sw.js',{type:'module',scope:'./',updateViaCache:'none'}).then(trackWorker).catch(error=>{registration=null;throw error;});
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
 registerCloudProducts([...c.sets.flatMap(s=>s.products||[]),...c.demo]);
 registerCloudProducts(c.unified.products,{unified:true});
 registerCloudMaterials(c.unified.materials);
 return {sets:c.sets,demo:c.demo};
}
async function leaseFor(member){
 const {data,error}=await supabase.auth.getSession();if(error||!data.session?.access_token)throw Error('برای فعال‌سازی آفلاین یک‌بار وارد حساب شو.');
 const response=await fetch(SUPABASE_URL+'/functions/v1/chido-offline-lease',{method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({device:getDevice()}),cache:'no-store'});
 if(!response.ok){const error=new Error(response.status===403?'مجوز یا اشتراک این حساب برای استفاده آفلاین معتبر نیست.':'اعتبارسنجی آفلاین انجام نشد.');error.status=response.status;throw error;}
 const grant=await response.json(),lease=await verifyOfflineGrant(grant,{device:getDevice()});
 if(!lease||ownerKey(lease.membership)!==ownerKey(member))throw Error('مجوز آفلاین معتبر نیست.');
 return {grant,lease};
}
export async function offlineStatus(member){
 const r=await validRecord(undefined,getDevice());if(!r||ownerKey(member)!==r.owner)return null;
 try{const cache=await caches.open(r.cacheName),keys=new Set((await cache.keys()).map(k=>k.url));if(!r.assetKeys.every(k=>keys.has(privateCacheKey(k))))return null;return r;}catch{return null;}
}
export function prepareOffline(member,progress=()=>{}){
 if(preparing)return preparing;
 preparing=(async()=>{
  if(navigator.onLine===false)throw Error('برای اولین آماده‌سازی به اینترنت نیاز است.');
  if(localStorage.getItem('chido-auth-v1-remember')==='no')throw Error('برای باز شدن بعد از بستن برنامه، با گزینه «مرا به خاطر بسپار» وارد شو.');
  const current=await getMembership({offlineAware:true});
  if(!current||ownerKey(current)!==ownerKey(member))throw Error('حساب فعال نیست.');
  const previous=await readRecord().catch(()=>null);if(previous&&previous.owner!==ownerKey(current))await clearOffline();
  progress('در حال اعتبارسنجی مجوز…');const {grant,lease}=await leaseFor(current);
  try{await navigator.storage?.persist?.();}catch{}
  progress('در حال آماده‌سازی فایل‌های برنامه…');await shellReady();
  progress('در حال دریافت فهرست محصولات و کالیته‌ها…');
  const sets=await loadCompanySets(current.company_id),demo=await loadDemoLibrary(current),unified=await loadUnifiedCatalogV3({strictOffline:true});
  const urls=new Map();function add(value){const key=assetIdentity(value);if(key&&!urls.has(key))urls.set(key,new URL(value,location.href).href);}
  for(const p of [...sets.flatMap(s=>s.products||[]),...demo,...unified.products,...cloudProductList(),...cloudProductInfoList()]){
   add(p.asset_url);add(p.thumbnail_url);
   if(p.asset_url&&p.glb_hash){const u=new URL(p.asset_url,location.href);u.searchParams.set('v',p.glb_hash);add(u.href);}
  }
  for(const f of listCloudMaterialFamilies()){add(f.paletteUrl);add(f.normalUrl);add(f.roughnessUrl);for(const s of f.swatches||[]){add(s.albedoUrl);add(s.thumbUrl);}}
  const cacheName=PRIVATE_PREFIX+ownerKey(current)+'-'+crypto.randomUUID(),cache=await caches.open(cacheName);
  let done=0;const entries=[...urls];const queue=[...entries];
  try{
   await Promise.all(Array.from({length:3},async()=>{while(queue.length){const [key,url]=queue.shift();const old=previous?.owner===ownerKey(current)&&previous?.cacheName?await (await caches.open(previous.cacheName)).match(privateCacheKey(key)):null;const response=old||await fetch(url,{mode:'cors',cache:'no-store'});if(!response.ok)throw Error('دریافت یکی از فایل‌های کتابخانه ناموفق بود.');await cache.put(privateCacheKey(key),response);progress('در حال ذخیره کتابخانه… '+(++done)+' / '+entries.length);}}));
   const confirmed=await getMembership({offlineAware:true});if(!confirmed||ownerKey(confirmed)!==ownerKey(current))throw Error('حساب در زمان آماده‌سازی تغییر کرده است.');
   const record={ready:true,owner:ownerKey(current),device:getDevice(),grant,lastSeen:Date.now(),cacheName,assetKeys:entries.map(x=>x[0]),catalog:{sets,demo,unified}};
   await writeRecord(record);
   for(const name of await caches.keys())if(name.startsWith(PRIVATE_PREFIX)&&name!==cacheName)await caches.delete(name);
   return {...record,lease};
  }catch(error){await caches.delete(cacheName);throw error;}
 })().finally(()=>{preparing=null;});
 return preparing;
}
export function mountOfflineTools(host,member,{onReady=()=>{},onMessage=()=>{}}={}){
 const panel=document.createElement('div');panel.className='chido-offline-tools';
 const update=document.createElement('button');update.type='button';update.className='offline-install';update.textContent='نسخه جدید آماده است · به‌روزرسانی';panel.append(update);
 const version=document.createElement('small');version.className='offline-version';version.textContent='نسخه '+STATIC_VERSION;panel.append(version);
 const updateStatus=document.createElement('small');updateStatus.className='offline-update-status';updateStatus.setAttribute('role','status');updateStatus.hidden=true;panel.append(updateStatus);
 const showUpdate=()=>{update.hidden=!installed()&&!workerReg?.waiting;update.textContent=workerReg?.waiting?'نسخه جدید آماده است · به‌روزرسانی':'به‌روزرسانی برنامه';version.hidden=update.hidden;};
 const listeners=new AbortController();const observer=new MutationObserver(()=>{if(!panel.isConnected){listeners.abort();observer.disconnect();}});
 showUpdate();window.addEventListener('chido-worker-change',showUpdate,{signal:listeners.signal});window.addEventListener('chido-install-change',showUpdate,{signal:listeners.signal});
 update.onclick=async()=>{if(update.disabled)return;update.disabled=true;updateStatus.hidden=false;const progress=message=>{if(panel.isConnected)updateStatus.textContent=message;};try{await updateChido(progress);}catch(error){progress(error.message||'به‌روزرسانی انجام نشد.');}finally{update.disabled=false;showUpdate();}};
 const install=document.createElement('button');install.type='button';install.className='offline-install';install.textContent='＋ نصب چیدو روی گوشی';panel.append(install);
 const updateInstall=()=>{install.hidden=installed()||!installPrompt;};updateInstall();window.addEventListener('chido-install-change',updateInstall,{signal:listeners.signal});install.onclick=async()=>{if(installPrompt)onMessage(await installChido());updateInstall();};
 if(member){
  const prepare=document.createElement('button');prepare.type='button';prepare.className='offline-prepare';prepare.textContent='آماده‌سازی آفلاین';const status=document.createElement('small');status.textContent='در حال بررسی حافظه…';panel.append(prepare,status);
  const show=record=>{if(!panel.isConnected)return;status.textContent=record?'✓ آماده کار بدون اینترنت تا '+new Date(record.lease.expiresAt).toLocaleDateString('fa-IR'):'هنوز برای کار آفلاین آماده نیست';prepare.textContent=record?'به‌روزرسانی آفلاین':'آماده‌سازی آفلاین';prepare.disabled=navigator.onLine===false;};
  void offlineStatus(member).then(record=>{show(record);if(navigator.onLine!==false&&(!record||record.lease.expiresAt-Date.now()<7*86400000)&&panel.isConnected)prepare.click();});
  prepare.onclick=async()=>{if(!panel.isConnected)return;prepare.disabled=true;try{const r=await prepareOffline(member,message=>{if(panel.isConnected)status.textContent=message;});show(r);onReady(r);onMessage('چیدو برای کار آفلاین آماده شد.');}catch(error){status.textContent=error.message||'آماده‌سازی انجام نشد.';prepare.disabled=false;}};
 }
 host.append(panel);observer.observe(document.body,{childList:true,subtree:true});
}
