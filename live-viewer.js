import {DirectLiveWatch} from './live-watch.js?v=20261218livefix1';
import {watchMarkup,renderWatchState} from './live-watch-ui.js?v=20261218livefix1';
import {Studio} from './scene.js?v=20261213material22';
import {supabase,getMembership,findActiveLiveSession,createLiveSession,getLiveShareLink,withLiveTimeout} from './chido-cloud.js?v=20261215session34';
const $=selector=>document.querySelector(selector);
const managerEmbed=new URLSearchParams(location.search).get('embed')==='company'&&window.parent!==window;
if(managerEmbed){document.body.classList.add('manager-embedded');$('.viewer-header').hidden=true;$('#authStatus').textContent='در حال بررسی دسترسی مدیر مجموعه…';}
let studio=null,active=null,channel=null,link='',lastScene='',lastCamera=null,checking=false,stopping=false,watch=null,member=null,wantWatch=false;
const setStatus=value=>{$('#watchStatus').textContent=value;};

async function showQr(url){
 link=url;$('#shareQr').textContent='در حال ساخت QR…';
 try{
  const QRCode=await import('./vendor/qrcode-1.5.4.mjs');
  if(link!==url)return;
  $('#shareQr').innerHTML=await QRCode.toString(url,{type:'svg',width:240,margin:1,errorCorrectionLevel:'M'});
  $('#shareStatus').textContent='QR آمادهٔ اشتراک‌گذاری است.';
 }catch(error){$('#shareQr').textContent='تولید QR در دسترس نیست؛ لینک را کپی کن.';console.warn(error);}
}
async function connect(session){
 if(active?.id!==session.id){
  active=session;link='';lastCamera=null;
  void (async()=>{const url=session.url||await getLiveShareLink(session.id);if(active?.id===session.id)await showQr(url);})().catch(error=>{$('#shareStatus').textContent=error.message||'دریافت QR انجام نشد.';});
 }
 if(wantWatch&&(watch.sessionId!==session.id||!watch.wanted))await watch.start(session.id,member.user.id);
}
async function refresh(){
 if(checking||stopping||!studio)return;
 checking=true;
 try{
  let session=await findActiveLiveSession(member.user.id);
  if(!session){
   setStatus('در حال آماده‌سازی نشست جدید…');
   const initialCamera={...studio.cameraSnapshot(),timestamp:0,waiting:true};
   session=await createLiveSession({sceneState:{...studio.exportLiveState(),timestamp:0,waiting:true,items:[],cloudProducts:[],liveMaterials:[],architecture:{floor:[],walls:[],windows:[]}},cameraState:initialCamera,membership:member});
  }
  await connect(session);

 }catch(error){console.error('Seller live monitor',error);$('#shareStatus').textContent=error.message||'اتصال به نشست زنده برقرار نشد.';setStatus('اتصال ناموفق؛ تلاش مجدد تا چند لحظه دیگر');if(wantWatch&&watch.lastKey)watch.emit('stale','در انتظار اینترنت؛ آخرین صحنه حفظ شد');else if(wantWatch&&!watch.wanted)watch.emit('error','آماده‌سازی نشست نمایش انجام نشد','ارتباط با سامانه برقرار نشد؛ تلاش دوباره را بزن.');}
 finally{checking=false;}
}
const watchStage=$('.watch-stage'),watchParent=watchStage.parentNode,watchNext=watchStage.nextSibling;
$('#viewerFov').oninput=event=>{
 const angle=watch?.setLensFov(event.target.value)||Number(event.target.value);
 $('#viewerFovValue').textContent=Math.round(angle).toLocaleString('fa-IR')+'°';
};
$('#showHere').onclick=async()=>{wantWatch=true;const dialog=$('#watchDialog');dialog.append(watchStage);if(!dialog.open)dialog.showModal();studio?.resize();await refresh();};
$('#closeWatch').onclick=()=>$('#watchDialog').close();
$('#watchDialog').addEventListener('close',()=>{wantWatch=false;watch?.stop();watchParent.insertBefore(watchStage,watchNext);studio?.resize();});
$('#renewLink').onclick=async()=>{await refresh();try{if(active){const url=link||await getLiveShareLink(active.id);await showQr(url);}}catch(error){$('#shareStatus').textContent=error.message||'دریافت لینک انجام نشد.';}};
$('#copyLink').onclick=async()=>{if(!link){$('#shareStatus').textContent='لینک هنوز آماده نیست.';return;}try{await navigator.clipboard.writeText(link);$('#shareStatus').textContent='لینک کپی شد.';}catch{$('#shareStatus').textContent='کپی خودکار ممکن نیست.';}};
$('#signOut').onclick=async()=>{stopping=true;await watch?.destroy();if(channel)await supabase.removeChannel(channel);studio?.destroy();await supabase.auth.signOut({scope:'local'});localStorage.removeItem('chido-site-role');sessionStorage.removeItem('chido-site-role');location.replace('login.html?retry=1');};
window.addEventListener('pagehide',event=>{if(event.persisted)return;stopping=true;watch?.destroy();if(channel)void supabase.removeChannel(channel);studio?.destroy();});
window.addEventListener('pageshow',event=>{if(event.persisted)void refresh();});

try{
 member=await getMembership();
 const allowed=managerEmbed?member?.role==='company_admin':member?.role==='branch'||member?.role==='company_admin';
 if(!allowed){
  if(managerEmbed)$('#authStatus').textContent='برای نمایش زنده با حساب مدیر مجموعه وارد شو.';
  else location.replace('login.html?retry=1');
 }
 else{
  const isManager=member.role==='company_admin',roleName=isManager?'مدیر مجموعه':'عامل فروش';
  $('#operatorName').textContent=(member.display_name||roleName)+' · '+(member.company?.name||'مجموعه');
  $('#viewerRoleLabel').textContent='پنل '+roleName;
  if(isManager){$('#watchRoleLabel').lastChild.textContent=' مانیتور مدیر مجموعه';$('.share-card p').textContent='این کد برای مشتری و بیننده است؛ حساب مدیر مجموعه خودش مستقیم به صحنه وصل می‌شود.';}
  $('#viewerShell').hidden=false;$('#authStatus').textContent='';
  studio=new Studio($('#viewport'),()=>{});studio.events?.abort();studio.setPhotoMode(true);
  $('#waitingOverlay').innerHTML=watchMarkup;
  watch=new DirectLiveWatch(studio,{onState:state=>{renderWatchState($('#waitingOverlay'),state);setStatus(state.label);},onCamera:state=>{lastCamera=state;}});
  $('#waitingOverlay [data-watch-retry]').onclick=async()=>{if(watch.wanted)await watch.retry();else{wantWatch=true;await refresh();}};
  $('#showHere').disabled=false;
  if(managerEmbed)wantWatch=true;
  await refresh();setInterval(()=>void refresh(),3000);
 }
}catch(error){$('#authStatus').textContent='اتصال به پنل نمایش زنده انجام نشد. صفحه را دوباره بارگذاری کن.';console.error(error);}
