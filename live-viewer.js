import {DirectLiveWatch} from './live-watch.js?v=20261218direct3';
import {watchMarkup,renderWatchState} from './live-watch-ui.js?v=20261218direct3';
import {Studio} from './scene.js?v=20261213material22';
import {supabase,getMembership} from './chido-cloud.js';
const $=selector=>document.querySelector(selector);
const managerEmbed=new URLSearchParams(location.search).get('embed')==='company'&&window.parent!==window;
if(managerEmbed){document.body.classList.add('manager-embedded');$('.viewer-header').hidden=true;$('#authStatus').textContent='در حال بررسی دسترسی مدیر مجموعه…';}
let studio=null,watch=null,member=null;
const watchStage=$('.watch-stage'),watchParent=watchStage.parentNode,watchNext=watchStage.nextSibling;
$('#viewerFov').oninput=event=>{
 const angle=watch?.setLensFov(event.target.value)||Number(event.target.value);
 $('#viewerFovValue').textContent=Math.round(angle).toLocaleString('fa-IR')+'°';
};
$('#showHere').onclick=async()=>{if(!watch)return;const dialog=$('#watchDialog');dialog.append(watchStage);if(!dialog.open)dialog.showModal();studio.resize();await watch.start(member.user.id);};
$('#closeWatch').onclick=()=>$('#watchDialog').close();
$('#watchDialog').addEventListener('close',()=>{void watch?.stop();watchParent.insertBefore(watchStage,watchNext);studio?.resize();});
$('#signOut').onclick=async()=>{await watch?.leave();watch?.destroy();studio?.destroy();await supabase.auth.signOut({scope:'local'});localStorage.removeItem('chido-site-role');sessionStorage.removeItem('chido-site-role');location.replace('login.html?retry=1');};
window.addEventListener('pagehide',event=>{if(event.persisted)return;watch?.destroy();studio?.destroy();});
window.addEventListener('pageshow',event=>{if(event.persisted)void watch?.refresh();});
try{
 member=await getMembership();
 const allowed=managerEmbed?member?.role==='company_admin':member?.role==='branch'||member?.role==='company_admin';
 if(!allowed){
  if(managerEmbed)$('#authStatus').textContent='برای نمایش زنده با حساب مدیر مجموعه وارد شو.';
  else location.replace('login.html?retry=1');
 }else{
  const isManager=member.role==='company_admin',roleName=isManager?'مدیر مجموعه':'عامل فروش';
  $('#operatorName').textContent=(member.display_name||roleName)+' · '+(member.company?.name||'مجموعه');
  $('#viewerRoleLabel').textContent='پنل '+roleName;
  if(isManager)$('#watchRoleLabel').lastChild.textContent=' مانیتور مدیر مجموعه';
  $('#viewerShell').hidden=false;$('#authStatus').textContent='';
  studio=new Studio($('#viewport'),()=>{});studio.events?.abort();studio.setPhotoMode(true);
  $('#waitingOverlay').innerHTML=watchMarkup;
  watch=new DirectLiveWatch(studio,{onState:state=>{renderWatchState($('#waitingOverlay'),state);$('#watchStatus').textContent=state.label;}});
  $('#waitingOverlay [data-watch-retry]').onclick=()=>void watch.retry();
  $('#showHere').disabled=false;
  await watch.register(member.user.id);
 }
}catch(error){$('#authStatus').textContent='اتصال به پنل نمایش زنده انجام نشد. صفحه را دوباره بارگذاری کن.';console.error(error);}
