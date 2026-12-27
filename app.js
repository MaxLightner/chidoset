import {libraryThumbnail,libraryHidden,libraryModel,publicLibraryCatalogIndexes} from './asset-library.js?v=0.18.23';
import {DirectLiveHost} from './live-approval-host.js?v=20261220live10';
import {bindAROrientation} from './ar-orientation.js?v=0.19.5';
import {mountMaterialPanel,materialSlotDescriptors,renderMaterialSlotThumbnails} from './material-panel.js?v=20261220mat1';
import {instanceMaterialMap,applyInstanceMaterialMap} from './material-roles.js?v=20261220live10';
import {rememberAccount,accountName} from './auth-storage.js';
import {MAX_SCENE_ITEMS,selectedSet,insertSet,applySetLayout,setLayoutState,setColorState,applySetColor,planThumbnail,setRecipe,defaultLayout,defaultColorway,equivalentLayout,equivalentColorway,controllerInstance,completeLayout,members,normalizeSetControllers} from './set-instances.js?v=20261217pick1';
import {cachePresets,validRecord,readRecord,readOfflineMembership,getDevice,clearOffline,ownerKey} from './offline-store.js?v=20261214sync28';
import {restoreCatalog,mountOfflineTools,persistAuthorizedCatalog} from './offline-ui.js?v=20261227model1';
import {readRecovery,saveRecovery,clearRecovery,filterPublishedScene} from './app-recovery.js';
import {runtimeHealth,recordRuntime,recordRuntimeError} from './runtime-health.js?v=0.16.1';
import {StudioCache,sceneStateKey} from './studio-cache.js';
import {endXRSession} from './xr-end.js';
import {accountLogin} from './account-login.js';
import {explainXR,requestARSession} from './xr.js?v=0.18.12';
import {photos,savePhoto,removePhoto} from './storage.js?v=0.12.2';
import {CAMERA_PHOTO_KIND,isCameraPhoto} from './camera-capture.js?v=0.5.4';
import {RUG_STYLES,rugPreviewDataUrl} from './rug-textures.js?v=0.5.4';
import {allowedCapacities,layoutOptions,buildLayout,layoutSummary,layoutPreviewSvg} from './layout-templates.js?v=0.5.4';
import {readDraft,saveDraft,clearDraft,listCustomLayouts,saveCustomLayout,overwriteCustomLayout,removeCustomLayout} from './layout-storage.js?v=0.5.4';
import {ASSET_CATEGORIES,RUG_SIZE_PRESETS,isLamp,isSofa,isTable,isWallArt,variantsFor,categoryForIndex,SHEEN_CHAIR_SAMPLE} from './asset-metadata.js?v=0.16.16';
import {savedPlanSvg} from './saved-plan.js?v=20261217pick3';
import {FLOOR_FINISHES,WALL_FINISHES,finishPreviewDataUrl} from './architecture-materials.js?v=0.18.9';
import {LiveMiniMap} from './minimap.js?v=20261221layout1';
import {defaultRoomPlan} from './room-plan.js?v=20261221layout1';
import {CUSHION_PRESETS} from './sofa-cushions.js?v=0.5.4';
import {getCloudProduct,getCloudProductInfo,cloudProductList,cloudProductInfoList,productDisplayCategory,isSetMember,isLegacyCatalogLive,getCloudMaterialSwatch,registerCloudProducts,registerCloudMaterials} from './cloud-product-registry.js';
import {supabase,activateBranch,signIn,signInShowroom,getMembership,loadCompanySets,loadDemoLibrary,loadUnifiedCatalogV3,renewProductThumbnail,refreshCloudMaterialsV3,saveOfficialLayout,saveOfficialColorway,updateDeviceHeartbeat,logActivity,getCompanyDashboard,requestOfficialLayout,archiveOfficialLayout,archiveOfficialColorway} from './chido-cloud.js';
const demoMode=location.pathname.replace(/\/$/,'')==='/demo';
if(demoMode)document.body.classList.add('chido-public-demo');
const studioCache=new StudioCache();
const modelRevision=value=>{try{const u=new URL(value,location.href);return u.origin+u.pathname+'?v='+String(u.searchParams.get('v')||'');}catch{return String(value||'');}};
let catalogRefreshAt=0,refreshingCatalog=null,catalogLoadError='';
const NETWORK_RETRY_MS=300000;
const temporaryNetworkError=e=>e?.name==='AuthRetryableFetchError'||e?.status===0||Number(e?.status)>=500||/fetch|network|timeout|timed out|gateway/i.test(e?.message||'');
function withNetworkDeadline(task,ms=6500){let timer;return Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Network timeout')),ms);})]).finally(()=>clearTimeout(timer));}
function refreshCatalogIfNeeded(){return refreshCloudSets().catch(error=>console.warn('Catalog refresh failed',error));}
function repaintOpenCatalog(){if(studio&&['add','accessories'].includes(arSheetMode)&&!$('#arToolSheet').hidden)renderSetCatalog($('#arSheetContent'),$('#arSheetTitle'),arSheetMode);}
const studioOwner=()=>cloudMembership?cloudMembership.company_id+':'+cloudMembership.user.id:'';
const $=s=>document.querySelector(s),app=$('#app'),fa=n=>n.toLocaleString('fa-IR');
let studio,Scene,palette,space='پذیرایی',layout='empty',supported=false,routeVersion=0,photoURLs=[],savedItems=[],arReport=null,sceneMemory=null,arStarting=false,lastXRErrorReport='',activeSavedLayoutId=null;
bindAROrientation($('#overlay'),{onViewportChange:()=>{
 studio?.onARViewportChange();

}});
const minimap=new LiveMiniMap($('#arMiniMap'),()=>studio,{
 getProducts:()=>[...publishedCatalogIndexes()].filter(i=>i>=0).map(index=>({index,name:getCloudProduct(index)?.name||getCloudProductInfo(index)?.name||libraryModel(index)?.name||catalogImages[index]?.[0]||'مدل'})),
 onToast:toast,onAdd:()=>showArSheet('add'),onOpen:openRoomPlanner,on3D:showDesignedRoom3D,onStartAR:startScanFromRoom,onTemplates:toggleRoomTemplates,
 onClose:()=>{closeArSheet();if(!studio?.interactive){$('#overlay').classList.remove('room-design-offline');$('#overlay').hidden=true;$('#arMiniMap').hidden=true;}else if(studio.session&&arReport)handleARReport(arReport);else if(studio.virtualMode)updateRoomArControls();},
 onFloor:()=>cycleRoomFinish('floor'),onWall:()=>cycleRoomFinish('wall')
});
let roomDesignOnLaunch=false,roomWaitingForFloor=false,activeQuickMaterialSlot=null,quickMaterialsForId=null,lastQuickMaterialKey='',photoUnavailableTimer=null;
let chidoMenuOpen=false;
let pendingARSession=null,calibrationPrompted=false,virtualRequested=false,returnToVirtual=false,pendingGalleryScene=null,pendingGalleryView=null;
let homeExitRequested=false,homeExitBusy=false,homeExitFallback=null;
let projectionFrame=null,projectionStudio=null,projectionCloseButton=null,projectionOpening=false;
const themes=[
 {name:'کرم و چوب',colors:['#cfbeaa','#c9bdae','#aa9882','#d7c8b4']},
 {name:'آبی و کرم',colors:['#7a9196','#d7c5b2','#879fa2','#c3b7a9']},
 {name:'سبز زیتونی',colors:['#909c84','#d4c6b4','#adba9d','#b6a793']}
];
let themeIndex=0,styleChoice='مینیمال',previewEnabled=false,peopleCount=5;
let offlineAccess=false;
let showroomIndexes=new Set(),catalogOwner='';
let cloudMembership=null,cloudSets=[],demoLibrary=[],activeCloudSetId=null,activeCloudLayout=null,activeCloudColorway=null,activeLiveSession=null;
let liveSceneTimer=null,lastLiveSceneSent=0,lastLiveCameraSent=0,lastLiveTransformsSent=0,lastLiveSceneKey=null;
let demoTour=null;
const liveHost=demoMode?null:new DirectLiveHost({getStudio:()=>studio,getMember:()=>cloudMembership,onRequest:id=>{if(activeLiveSession?.id===id)return;activeLiveSession=id?{id}:null;lastLiveSceneKey=null;lastLiveCameraSent=0;lastLiveTransformsSent=0;},onConnection:state=>{const el=document.querySelector('#liveConnectionStatus');if(el)el.hidden=state!=='reconnecting';}});
let appSessionLogged=false,lastHeartbeatAt=0;
const catalogImages=[
 ['کاناپه','<rect x="14" y="24" width="74" height="46" rx="10"/><path d="M16 38h70M32 42v25m37-25v25"/>'],
 ['تک‌نفره','<rect x="27" y="20" width="48" height="54" rx="10"/><path d="M28 40h46"/>'],
 ['میز جلو مبلی','<rect x="14" y="31" width="74" height="32" rx="6"/><path d="M27 31v32m48-32v32"/>'],
 ['صندلی','<rect x="27" y="20" width="48" height="54" rx="10"/><path d="M28 40h46"/>'],
 ['گلدان','<path d="M39 71h24l7-35H33zM51 35V12m0 23-15-14m15 9 18-13"/><path d="M33 22q15-20 18 9M70 17q-20-5-19 13"/>'],
 ['کوسن','<rect x="22" y="23" width="58" height="49" rx="14"/><path d="M29 30q23 12 44 0m-44 34q23-12 44 0"/>'],
 ['آباژور','<path d="M36 24h30l9 29H27zM51 53v25M33 79h36"/>'],
 ['فرش','<rect x="13" y="20" width="77" height="60" rx="3"/><path d="M22 26h59v48H22zM51 34l19 16-19 16-19-16z"/>'],
 ['تخت خواب','<rect x="20" y="12" width="60" height="76" rx="4"/><rect x="25" y="25" width="50" height="54" rx="5"/><rect x="27" y="30" width="21" height="15" rx="4"/><rect x="52" y="30" width="21" height="15" rx="4"/>'],
 ['میز کار','<rect x="13" y="25" width="74" height="40" rx="3"/><path d="M22 66v14m56-14v14M25 35h20v20H25z"/>'],
 ['میز ناهارخوری','<rect x="20" y="22" width="60" height="58" rx="8"/><path d="M31 13h38M31 88h38M11 36v30m78-30v30"/>'],
 ['صندلی ناهارخوری','<rect x="29" y="20" width="42" height="58" rx="5"/><path d="M29 36h42M36 68h28"/>'],
 ['میز عسلی مربعی','<rect x="25" y="24" width="50" height="50" rx="5"/><path d="M36 33h28v32H36z"/>'],
 ['میز جلو مبلی مربعی بزرگ','<rect x="13" y="13" width="74" height="74" rx="6"/><path d="M27 27h46v46H27z"/>'],
 ['آباژور رومیزی','<path d="M34 38h32l8 22H26zM50 60v20M37 83h26"/>'],
 ['آباژور سه‌پایه','<path d="M36 22h28l12 30H24zM50 52L27 87M50 52v35m0-35 23 35"/>'],
 ['تابلو عمودی کوچک','<rect x="33" y="12" width="34" height="77"/><path d="M40 57l10-22 11 15"/>'],
 ['تابلو افقی کوچک','<rect x="16" y="31" width="68" height="38"/><path d="M23 61l16-21 21 17 13-20"/>'],
 ['تابلو مربع','<rect x="24" y="21" width="52" height="55"/><path d="M30 70l14-27 14 10 10-19"/>'],
 ['تابلو افقی بزرگ','<rect x="8" y="28" width="84" height="46"/><path d="M14 68l25-27 19 14 20-21"/>'],
 ['تابلو عمودی بزرگ','<rect x="28" y="8" width="44" height="84"/><path d="M33 82l20-28 14 13"/>'],
 ['تابلو سه‌تکه','<rect x="5" y="24" width="28" height="59"/><rect x="37" y="13" width="28" height="70"/><rect x="69" y="24" width="26" height="59"/>']
,
 ['آباژور رومیزی','<path d="M34 19h32l7 27H27zM50 47v27M34 77h32"/>'],
 ['آباژور سه پایه','<path d="M31 20h38l6 30H25zM50 50L28 81m22-31v34m0-34 22 31"/>'],
 ['تابلو عمودی کوچک','<rect x="27" y="13" width="46" height="76" rx="2"/><path d="M34 72l12-24 13 8 7-23"/>'],
 ['تابلو افقی کوچک','<rect x="11" y="26" width="78" height="47" rx="2"/><path d="M19 65l20-25 17 15 22-21"/>'],
 ['تابلو مربعی','<rect x="21" y="21" width="58" height="58" rx="2"/><path d="M28 69l13-25 16 12 15-22"/>'],
 ['تابلو افقی بزرگ','<rect x="7" y="24" width="86" height="50" rx="2"/><path d="M14 65l25-25 18 12 29-17"/>'],
 ['تابلو عمودی بزرگ','<rect x="28" y="7" width="44" height="86" rx="2"/><path d="M33 80l12-28 15 11 8-29"/>'],
 ['تابلو چند تکه','<rect x="8" y="22" width="24" height="57"/><rect x="38" y="14" width="24" height="71"/><rect x="68" y="22" width="24" height="57"/>']];
catalogImages.splice(22,10,
 ['مبل سه‌نفره پارچه‌ای تیره',catalogImages[0][1]],
 ['مبل دونفره پارچه‌ای تیره',catalogImages[0][1]],
 ['مبل تک‌نفره پارچه‌ای تیره',catalogImages[1][1]],
 ['میز جلو مبلی چوب و فلز',catalogImages[2][1]],
 ['میز عسلی چوب و فلز',catalogImages[12][1]],
 ['میز دکوری شیشه‌ای',catalogImages[12][1]],
 ['آباژور رومیزی کریستالی',catalogImages[14][1]],
 ['چراغ ایستاده فلزی',catalogImages[6][1]],
 ['شمعدان دکوری',catalogImages[4][1]],
 ['فرش پتینه طوسی',catalogImages[7][1]]
);
function objectIcon(index){return `<svg viewBox="0 0 100 100" class="object-icon" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${catalogImages[index]?.[1]||''}</svg>`;}
function planSketch(kind){return layoutPreviewSvg(buildLayout({room:space,kind,capacity:peopleCount}));}
const sofa=`<path d="M83 184V143q0-15 17-15h123q17 0 17 15v41M83 158H64q-11 0-11 12v51h215v-51q0-12-12-12h-16M78 183h165v24H78zM64 221v15m192-15v15M159 133v46M79 190l-17-22m184 22 13-22"/>`;
const sketches={
 living:sofa+`<path d="M285 221v-99m-26 0h52l-12-39h-29zM282 221h27M77 261h183l28-20H105z"/>`,
 dining:`<path d="M67 151h209l-22 24H47zM65 177v78m192-78v78M91 150v-55h49v55m-44-27h38M188 150V95h49v55m-43-27h38M103 196v61m-38-72h55v25H65m135-25h55v25h-55m2 0v47m49-47v47"/>`,
 bedroom:`<path d="M62 215v-92q0-13 14-13h179q13 0 13 13v92M60 167h211l19 50H42zM42 217v24m248-24v24M79 152v-25h68v25zm95 0v-25h68v25zM47 228h237M80 168l-6 41m171-41 9 41"/>`,
 office:`<path d="M54 160h225v13H54zM70 174v78m190-78v78M111 157V98h105v59m-57-2v-18m-18 18h36M143 190h56v27h-56zM171 218v28m-26 9 26-9 27 9M145 188v-30m51 30v-30"/>`,
 phone:`<rect x="103" y="45" width="128" height="228" rx="19"/><path d="M146 59h43M144 256h44M120 115v-20h20m55 0h20v20m0 87v20h-20m-55 0h-20v-20M147 150l21-12 24 12v29l-24 13-21-13zm0 0 21 14 24-14m-24 14v28"/>`,
 gallery:`<rect x="55" y="70" width="220" height="170" rx="4"/><path d="m65 222 58-68 47 45 34-33 61 56M76 54h213v167"/><circle cx="220" cy="117" r="15"/>`
};
function svg(kind='living'){return `<svg viewBox="0 0 330 300" class="sketch" aria-hidden="true">${sketches[kind]||sketches.living}</svg>`;}
function heroArt(){return `<svg viewBox="0 0 600 520" class="sketch" aria-hidden="true"><g stroke="#c4c8b8" stroke-width=".8"><path d="M60 380l260 86 236-106-234-85zM60 380V133l262-67 234 68v226M322 66v209M77 374l245 79 218-98"/><path d="M91 153l119-30v119L91 272zM151 138v118m-60-48 119-34"/></g><g transform="translate(57 110)"><path d="M73 215v-81q0-18 18-16l157 19q19 2 19 18v78M73 157l-35-5q-13-2-13 14v73l244 43 94-45v-68q0-12-11-9l-36 16M25 194l242 39 96-44M44 198v25l222 39 76-36v-28M267 233v49M52 244v23m194 12v22m95-54v21M75 164l190 30 48-18M171 133v45"/><path stroke="#9aa18d" d="M26 191l241 38 94-44m-286-25 189 30 45-17"/></g><path d="M328 389l76-33 75 23-77 36zM328 389v12l74 28 77-35v-15M338 403v25m126-26v25M401 429v14"/><path d="M443 286v-109m-35 0h70l-17-55h-39zM427 293l17-7 18 7M443 122v-12"/><path d="M499 332v-49m-17 41q-30-8-26-34 27-3 43 33m1-18q-3-30 21-41 18 24-21 41M481 331h38l-6 38h-25z"/><path stroke="#c2c6b7" d="m100 411 218 66 210-96M90 422l227 69m49-31 143-64"/><path stroke="#9da58f" d="M281 77l10 10m-15 4 11-2M75 310l-15 7m13-16-4 12"/></svg>`;}
function toast(message){$('#toast').textContent=message;$('#toast').style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').style.display='none',4500);}
function footer(){return `<footer class="foot"><span>خانه، به سلیقهٔ تو.</span><span dir="ltr">CHIDO · 0.7.0</span></footer>`;}
function heading(step,title,sub,back){return `<div class="page-heading"><div><span class="eyebrow">${step}</span><h1>${title}</h1><p>${sub}</p></div>${back?`<a class="back" href="#${back}">بازگشت ←</a>`:''}</div>`;}
async function full(){if(document.fullscreenElement){await document.exitFullscreen();return;}if(!document.documentElement.requestFullscreen){toast('مرورگر شما تمام‌صفحه را پشتیبانی نمی‌کند.');return;}try{await document.documentElement.requestFullscreen();}catch{toast('ورود به تمام‌صفحه ممکن نشد؛ می‌توانی ادامه بدهی.');}}

async function support(){try{supported=!!(isSecureContext&&navigator.xr&&await navigator.xr.isSessionSupported('immersive-ar'));}catch{supported=false;}return supported;}
async function loadScene(){if(!Scene){const m=await import('./scene.js?v=20261221layout1');Scene=m.Studio;palette=m.palette;}}
let draftTimer=null;
function currentSceneRecord(){
 if(!studio)return null;
 return {scene:studio.exportState(),setId:activeCloudSetId,room:space,layout,capacity:peopleCount,style:styleChoice,theme:themeIndex};
}
function persistDraft(){
 if(demoMode)return;
 if(!studio||studio.ownerKey!==studioOwner())return;
 try{saveRecovery(cloudMembership,currentSceneRecord());}catch(error){console.warn('Draft save unavailable',error);}
}
function scheduleDraftSave(){
 clearTimeout(draftTimer);
 draftTimer=setTimeout(persistDraft,500);
}
function loadSceneRecord(record){
 if(!record?.scene)return;
 activeSavedLayoutId=record.id||null;if(record.setId)activeCloudSetId=record.setId;
 sceneMemory=record.scene;space=record.room||'پذیرایی';layout=record.layout||'empty';
 peopleCount=Number(record.capacity)||5;styleChoice=record.style||'مینیمال';themeIndex=record.theme||0;
}
window.addEventListener('pagehide',()=>{persistDraft();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)persistDraft();});
function syncObjectLock(){
 const locked=!!studio?.lockedItem;
 $('#quickUnlock').hidden=!locked;
 $('#arSceneTool').classList.toggle('locked',locked);
 $('#arSceneTool').title=locked?'انتخاب قفل است · '+studio.lockedItem.userData.product.name:'اشیای صحنه';
}
let cadObjectFrame=0,cadObjectKey='';
function updateObjects(){
 if(!studio)return;
 if(minimap.expanded){
  minimap.requestRender();scheduleDraftSave();if(activeLiveSession)scheduleLiveScenePublish(true);
  const key=studio.items.map(m=>m.userData.id+':'+m.userData.index+':'+!!m.userData.hidden).join(',')+'|'+(studio.selected?.userData.id??'')+'|'+(studio.lockedItem?.userData.id??'');
  if(key===cadObjectKey)return;cadObjectKey=key;
  if(!cadObjectFrame)cadObjectFrame=requestAnimationFrame(()=>{cadObjectFrame=0;updateObjectsNow();if(minimap.expanded)studio?.onSelectionScreen?.();});
  return;
 }
 cadObjectKey='';updateObjectsNow();
}
function updateObjectsNow(){if(!studio)return;syncObjectLock();updateSetTools();const buttons=studio.items.map(m=>`<button data-object="${m.userData.id}" class="${m===studio.selected?'selected':''}">${m.userData.product.name}</button>`).join('');for(const selector of ['#objects']){const el=$(selector);if(el&&el.dataset.objectList!==buttons){el.dataset.objectList=buttons;el.innerHTML=buttons||'<small>یک قطعه اضافه کن.</small>';el.querySelectorAll('[data-object]').forEach(b=>b.onclick=()=>studio.select(studio.items.find(m=>m.userData.id===+b.dataset.object)));}}
 const mesh=studio.selected,label=mesh?mesh.userData.product.name+' · '+mesh.userData.product.size.map(v=>fa(Math.round(v*100))).join(' × ')+' سانتی‌متر':'یک قطعه را لمس کن';for(const id of ['selection','arSelection']){const el=$('#'+id);if(el)el.textContent=label;}
 const rotation=$('#rotation');if(rotation)rotation.value=mesh?Math.round(mesh.rotation.y*180/Math.PI)%360:0;
 for(const id of ['rotate','delete','rotation']){const el=$('#'+id);if(el)el.disabled=!mesh;}for(const id of ['selectedARTools']){const el=$('#'+id);if(el)el.hidden=!mesh;}
 updateMeasurements();minimap.requestRender();scheduleDraftSave();if(activeLiveSession)scheduleLiveScenePublish(true);}
function updateMeasurements(){if(!studio)return;const m=studio.measurement();for(const id of ['measurement','arMeasurement']){const el=$('#'+id);if(el)el.textContent=`A—B: ${fa(m.measuredCm)} سانتی‌متر اندازه‌گیری‌شده · ضریب ${fa(m.scale)} · طول اصلاح‌شده ${fa(m.correctedCm)} سانتی‌متر`;}}
function calibrationControls(prefix=''){return `<div class="calibration-controls"><p class="measurement" id="${prefix?'arMeasurement':'measurement'}"></p><label for="${prefix}actual">طول واقعی A—B (۱۰۰ تا ۱۰۰۰ سانتی‌متر)</label><div class="input-row"><input id="${prefix}actual" type="number" inputmode="decimal" min="100" max="1000" step="0.1" placeholder="مثلاً ۱۰۰"><button id="${prefix}calibrate">کالیبره کن</button><button id="${prefix}resetScale">۱:۱</button></div><small>A کل صحنه را جابه‌جا می‌کند و B جهت آن را تعیین می‌کند.</small></div>`;}
function bindCalibration(prefix=''){
 const initial=studio.measurement(),input=$('#'+prefix+'actual');
 if(initial.actualCm!==null)input.value=initial.actualCm;
 else input.value=Math.round(initial.measuredCm);
 const fail=fn=>()=>{try{fn();}catch(error){toast(error.message);}};
 $('#'+prefix+'calibrate').onclick=fail(()=>{
  const requested=Number(input.value);
  if(!Number.isFinite(requested)||requested<10||requested>2000)throw Error('طول واقعی A/B را بین ۱۰ تا ۲۰۰۰ سانتی‌متر وارد کن.');
  const before=studio.measurement().scale;
  const result=studio.calibrate(requested);
  updateMeasurements();
  const physicalWidth=studio.roomPlan?.w||0;
  const physicalDepth=studio.roomPlan?.d||0;
  const factor=result.scale.toLocaleString('fa-IR',{maximumFractionDigits:3});
  const worldWidth=(physicalWidth*result.scale).toLocaleString('fa-IR',{maximumFractionDigits:2});
  const note=studio.roomPlan?' · عرض اتاق در مختصات AR: '+worldWidth+' متر':'';
  $('#arMeasurement').textContent='مقیاس اعمال شد: '+factor+'× · A/B واقعی '+requested.toLocaleString('fa-IR')+' سانتی‌متر'+note;
  studio.root.updateMatrixWorld(true);
  if(Math.abs(studio.root.scale.x-result.scale)>.00001)throw Error('مقیاس در رندر به‌روزرسانی نشد.');
  studio.wideView?.active&&studio.wideView.draw();
  toast('مقیاس '+factor+'× اعمال شد'+(Math.abs(before-result.scale)<.001?' (بدون تغییر نسبت به قبل)':'')+'.');
 });
 $('#'+prefix+'resetScale').onclick=fail(()=>{studio.resetCalibration();updateMeasurements();input.value=studio.measurement().measuredCm.toFixed(1);toast('مقیاس ۱:۱ اعمال شد.');});
 input.addEventListener('focus',()=>{
  input.select();
  requestAnimationFrame(positionCalibrationSheetForKeyboard);
 });
 input.addEventListener('click',()=>input.select());
 input.addEventListener('keydown',event=>{
  if(event.key!=='Enter')return;
  event.preventDefault();
  $('#'+prefix+'calibrate').click();
  if(prefix==='ar'){
   input.blur();
   closeCalibrationKeypad();
  }else input.blur();
 });
}
// The numeric calibration sheet must stay above a tablet's software keyboard.
function positionCalibrationSheetForKeyboard(){
 const sheet=$('#abCalibrationSheet'),viewport=window.visualViewport;
 if(!sheet||sheet.hidden)return;
 const covered=viewport?Math.max(0,innerHeight-(viewport.offsetTop+viewport.height)):0;
 sheet.style.position='fixed';
 sheet.style.top='auto';
 sheet.style.bottom=Math.max(12,covered+12)+'px';
 sheet.style.maxHeight=Math.max(120,(viewport?.height||innerHeight)-24)+'px';
 sheet.style.overflowY='auto';
}
window.visualViewport?.addEventListener('resize',positionCalibrationSheetForKeyboard);
window.visualViewport?.addEventListener('scroll',positionCalibrationSheetForKeyboard);
function showCalibrationKeypad(){
 const input=$('#aractual');input.blur();input.dataset.replaceNext='true';
 $('#overlay').classList.add('ab-keypad-open');
 positionCalibrationSheetForKeyboard();
}
function closeCalibrationKeypad(){
 $('#overlay').classList.remove('ab-keypad-open');
 $('#aractual').blur();
 $('#abCalibrationSheet').hidden=true;
 studio?.setRoomCalibrationGuides(false);
}
document.querySelectorAll('#arNumericPad [data-calkey]').forEach(button=>{
 button.addEventListener('click',()=>{
  const input=$('#aractual'),key=button.dataset.calkey;
  if(key==='ثبت و بستن'){
   if(!Number.isFinite(Number(input.value))||Number(input.value)<10||Number(input.value)>2000){toast('طول باید بین ۱۰ تا ۲۰۰۰ سانتی‌متر باشد.');return;}
   $('#arcalibrate').click();closeCalibrationKeypad();return;
  }
  if(key==='پاک کردن'){input.value='';input.dataset.replaceNext='false';return;}
  if(key==='⌫'){input.value=input.value.slice(0,-1);input.dataset.replaceNext='false';return;}
  if(input.dataset.replaceNext==='true'){input.value='';input.dataset.replaceNext='false';}
  if(key==='.'&&input.value.includes('.'))return;
  if(input.value.length<8)input.value+=key;
 });
});
$('#aractual').addEventListener('click',showCalibrationKeypad);
// Internal keypad for room geometry fields; readonly inputs never summon native keyboard.
function useRoomPropertyKeypad(input,onCommit){
 input.readOnly=true;input.inputMode='none';
 input.addEventListener('click',()=>{
  document.querySelector('#roomPropertyKeypad')?.remove();
  let replacing=true;
  const pad=document.createElement('div');
  pad.id='roomPropertyKeypad';pad.className='room-property-keypad';
  pad.innerHTML='<strong>مقدار جدید (متر)</strong><div class="value">'+input.value+'</div><div class="keys">'+
   ['1','2','3','4','5','6','7','8','9','⌫','0','.','پاک','ثبت'].map(key=>'<button type="button" data-room-key="'+key+'">'+key+'</button>').join('')+
   '</div><button type="button" data-room-cancel>انصراف</button>';
  $('#arToolSheet').append(pad);
  pad.querySelector('[data-room-cancel]').onclick=()=>pad.remove();
  pad.querySelectorAll('[data-room-key]').forEach(button=>button.onclick=()=>{
   const key=button.dataset.roomKey;
   if(key==='ثبت'){
    if(!Number.isFinite(Number(input.value))){toast('عدد معتبر وارد کن.');return;}
    pad.remove();onCommit();return;
   }
   if(key==='پاک'){input.value='';replacing=false;}
   else if(key==='⌫'){input.value=input.value.slice(0,-1);replacing=false;}
   else{
    if(replacing){input.value='';replacing=false;}
    if(key!=='.'||!input.value.includes('.'))input.value+=key;
   }
   pad.querySelector('.value').textContent=input.value||'۰';
  });
  input.blur();
 });
}


function snapshotItems(){savedItems=studio?studio.items.map(m=>({id:m.userData.id,name:m.userData.product.name,price:m.userData.price,color:'#'+m.material.color.getHexString()})):savedItems;}
function uploadControl(){return `<label class="upload">بارگذاری تصویر +<input id="upload" type="file" accept="image/png,image/jpeg,image/webp" multiple></label>`;}
async function uploadFiles(e){const files=[...e.target.files];if(files.length>20){toast('هر بار حداکثر ۲۰ تصویر بارگذاری کن.');return;}let count=0;for(const f of files){if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>15*1024*1024){toast('فقط PNG، JPEG و WebP تا ۱۵ مگابایت پذیرفته می‌شود.');continue;}try{const img=await createImageBitmap(f);img.close();await savePhoto(f,'تصویر بارگذاری‌شده',null,studioOwner());count++;}catch{toast('تصویر خوانده یا ذخیره نشد؛ فضای مرورگر را بررسی کن.');}}if(count){toast(`${fa(count)} تصویر به گالری اضافه شد.`);await render();}e.target.value='';}
function openLayoutForScanning(kind,record=null){
 if(record)loadSceneRecord(record);
 else{layout=kind;sceneMemory=null;activeSavedLayoutId=null;clearDraft();clearRecovery(cloudMembership);}
 previewEnabled=false;
 // Start immersive permission request inside the original click event.
 // Awaiting route rendering before this call loses the browser's user activation.
 $('#overlay').hidden=false;$('#scanReadiness').hidden=false;$('#scanStage').textContent='در حال بارگذاری موتور و درخواست دسترسی دوربین…';$('#scanProgress').value=0;
 pendingARSession=requestARSession(navigator.xr,$('#overlay'),false);
 pendingARSession.catch(()=>{}); // Render handles the actual rejection.
 location.hash='studio';
}
let membershipCheckedAt=0;
async function appMembership(){
 if(demoMode)return (await import('./demo-client.js')).DEMO_MEMBER;
 const offline=async()=>{const member=await readOfflineMembership();if(!member)return null;const r=await validRecord(undefined,getDevice());if(!r)return null;if(catalogOwner===r.owner){offlineAccess=true;return member;}const data=restoreCatalog(r);cloudSets=data.sets;demoLibrary=data.demo;showroomIndexes=new Set(data.indexes||[]);catalogOwner=r.owner;offlineAccess=true;return member;};
 if(navigator.onLine===false)return offline();
 try{
  const cached=await validRecord(undefined,getDevice());const {data:auth,error:authError}=await withNetworkDeadline(supabase.auth.getSession());if(authError){if(cached)return offline();throw authError;}if(cached&&!auth?.session)return offline();
  const member=await withNetworkDeadline(getMembership({offlineAware:true}));
  const old=await readRecord().catch(()=>null);
  if(member&&ownerKey(member)!==ownerKey(cloudMembership)){cloudSets=[];demoLibrary=[];showroomIndexes.clear();catalogOwner='';catalogRefreshAt=0;registerCloudProducts([],{unified:true});registerCloudMaterials([]);}
  if(old&&member&&ownerKey(member)!==old.owner)await clearOffline();
  if(!member){if(cached)return offline();cloudSets=[];demoLibrary=[];showroomIndexes.clear();catalogOwner='';registerCloudProducts([],{unified:true});registerCloudMaterials([]);}
  if(member&&cached?.owner===ownerKey(member)&&catalogOwner!==cached.owner){const data=restoreCatalog(cached);cloudSets=data.sets;demoLibrary=data.demo;showroomIndexes=new Set(data.indexes||[]);catalogOwner=cached.owner;}
  offlineAccess=false;return member;
 }catch(error){if(temporaryNetworkError(error))return offline();throw error;}
}
window.addEventListener('online',()=>{membershipCheckedAt=0;catalogRefreshAt=0;if(studio){void refreshCatalogIfNeeded().then(()=>studio?.retryMissingMaterials?.());}else if(cloudMembership)void refreshCatalogIfNeeded();else void render();});
window.addEventListener('offline',()=>{membershipCheckedAt=0;catalogRefreshAt=0;persistDraft();});
window.addEventListener('chido-catalog-sync',()=>void refreshCloudSets({force:true}).catch(error=>toast(error.message||'همگام‌سازی ناموفق بود.')));

function updateAccountHeader(){
 const identity=$('#appIdentity'),member=cloudMembership;
 identity.hidden=!member;
 $('#arIdentity').textContent=member?`${member.display_name||accountName('chido-auth-v1')||member.user?.email?.split('@')[0]||'کاربر'} · ${member.company?.name||'مجموعه'}`:'';
 identity.textContent=member?`${member.display_name||accountName('chido-auth-v1')||member.user?.user_metadata?.display_name||member.user?.email?.split('@')[0]||'کاربر'} · ${member.company?.name||'مجموعه'}`:'';
 $('#appSignOut').hidden=demoMode||!member;
 $('#companyLink').hidden=member?.role!=='company_admin';
 document.body.dataset.signedIn=String(!!member);
}
$('#appSignOut').onclick=async()=>{if(demoMode||studio?.session)return;await liveHost.leave();await clearOffline();const {error}=await supabase.auth.signOut({scope:'local'});if(error&&navigator.onLine!==false){toast('خروج انجام نشد. دوباره تلاش کن.');return;}localStorage.removeItem('chido-auth-v1');sessionStorage.removeItem('chido-auth-v1');offlineAccess=false;catalogRefreshAt=0;clearRecovery(cloudMembership);if(studio){const departing=studio;studio=null;departing.destroy();}studioCache.drop();cloudMembership=null;cloudSets=[];demoLibrary=[];showroomIndexes.clear();catalogOwner='';registerCloudProducts([],{unified:true});registerCloudMaterials([]);membershipCheckedAt=0;appSessionLogged=false;sceneMemory=null;pendingGalleryScene=null;pendingGalleryView=null;clearDraft();location.hash='welcome';void render();};
async function render({reuseCatalog=false}={}){const version=++routeVersion;let route=location.hash.slice(1)||'welcome';
 if(demoMode&&['welcome','access'].includes(route)){route='studio';virtualRequested=true;history.replaceState(null,'',location.pathname+location.search+'#studio');}
 recordRuntime('route-start',studio?.renderer,['welcome','studio','spaces','layouts','entry','gallery','invoice'].includes(route)?route:'other');
 if(studio?.session){if(location.hash!=='#studio')history.replaceState(null,'',location.pathname+location.search+'#studio');return;}
 if(['spaces','layouts','detail','entry'].includes(route)){route='studio';virtualRequested=true;history.replaceState(null,'',location.pathname+location.search+'#studio');}
 if(route==='access'){route='welcome';history.replaceState(null,'',location.pathname+location.search+'#welcome');}
 document.body.dataset.route=route;
  if(!reuseCatalog&&(!cloudMembership||membershipCheckedAt===0||(offlineAccess&&navigator.onLine!==false&&Date.now()-membershipCheckedAt>NETWORK_RETRY_MS))){
   if(route==='welcome'&&!cloudMembership){
    // The login screen must render even when the account service is unreachable.
    void appMembership().then(member=>{
     if(version!==routeVersion)return;
     membershipCheckedAt=Date.now();
     if(member){cloudMembership=member;return render({reuseCatalog:true});}
    }).catch(error=>console.warn('Chido account check failed',error));
   }else{
    try{cloudMembership=await appMembership();membershipCheckedAt=Date.now();}catch(error){console.warn('Chido account check failed',error);}
   }
  }
 if(version!==routeVersion)return;
 if(studioCache.entry&&studioCache.entry.owner!==studioOwner()){sceneMemory=null;activeCloudSetId=null;activeCloudLayout=null;activeCloudColorway=null;}
 updateAccountHeader();
 if(!cloudMembership&&route!=='welcome'){location.hash='welcome';return;}
 if(cloudMembership){
  if(!demoMode&&!offlineAccess&&navigator.onLine!==false&&!appSessionLogged){appSessionLogged=true;void logActivity(cloudMembership,'app_opened',{role:cloudMembership.role});}
  if(!offlineAccess&&navigator.onLine!==false&&cloudMembership.role==='branch'&&Date.now()-lastHeartbeatAt>60000){lastHeartbeatAt=Date.now();void updateDeviceHeartbeat(cloudMembership);}
 }
 closeProjectionScanner(false);closeChidoMenu();minimap.collapse();unmountVirtualViewport();$('#overlay').hidden=true;
 if(studio){
  studio.leaveVirtual?.();
  const previous=studio;
  try{if(previous.ownerKey===studioOwner()){persistDraft();snapshotItems();sceneMemory=previous.exportState();}else{sceneMemory=null;activeCloudSetId=null;activeCloudLayout=null;activeCloudColorway=null;}}catch(error){console.warn('Scene snapshot before navigation',error);}
  studio=null;
  recordRuntime('park-start',previous.renderer);studioCache.park(previous,previous.ownerKey);recordRuntime('park-complete',previous.renderer);
 }
 photoURLs.forEach(URL.revokeObjectURL);photoURLs=[];
 if(route==='welcome'){
  app.innerHTML=`<section class="welcome-screen"><div class="welcome-title"><h1>CHIDO</h1><p>خانه را جور دیگری ببینید</p></div><img class="welcome-photo" src="assets/welcome.webp?v=0.16.10" width="853" height="1280" fetchpriority="high" alt="صندلی کرم و گلدان در فضایی آرام">${cloudMembership?`<div class="welcome-bottom">${readRecovery(cloudMembership)?'<button class="primary" id="resumeLastLayout">ادامه آخرین چیدمان <span>→</span></button>':''}<button class="${readRecovery(cloudMembership)?'quick-ar':'primary'}" id="welcome">${readRecovery(cloudMembership)?'شروع چیدمان جدید':'ورود به نمایشگاه'} <span>→</span></button><button class="quick-ar" id="startRoomDesigner">▣ طراحی اتاق (نقشه دوبعدی)</button></div>`:`<form id="accountLoginForm" class="entry-login"><h2>ورود به اپ چیدو</h2><label for="accountUsername">نام کاربری</label><input id="accountUsername" name="username" autocomplete="username" dir="ltr" required maxlength="254"><label for="accountPassword">رمز عبور</label><input id="accountPassword" name="password" type="password" autocomplete="current-password" dir="ltr" required maxlength="128"><label class="remember-line"><input id="appRemember" type="checkbox" checked> مرا به خاطر بسپار</label><button class="primary" type="submit">ورود به اپلیکیشن</button><p id="accessMessage" role="status" aria-live="polite"></p></form>`}</section>`;
  recordRuntime('home-dom-ready');
  if(cloudMembership&&navigator.onLine!==false)void refreshCloudSets().catch(error=>console.warn('Preset retry deferred',error));
  mountOfflineTools(document.querySelector('.welcome-screen'),cloudMembership,{onPrepare:async()=>{await refreshCloudSets({force:true});return validRecord(undefined,getDevice());},onMessage:toast});
  if(!cloudMembership){
   $('#accountUsername').value=accountName('chido-auth-v1');
   $('#appRemember').checked=localStorage.getItem('chido-auth-v1-remember')!=='no';
   $('#accountLoginForm').onsubmit=async event=>{event.preventDefault();const button=event.submitter,message=$('#accessMessage');button.disabled=true;message.textContent='در حال ورود…';try{const username=$('#accountUsername').value,result=await accountLogin(username,$('#accountPassword').value);if(result.role==='central')throw Error('حساب مدیر مرکزی از «ورود به سایت» وارد می‌شود.');rememberAccount('chido-auth-v1',true,username);const {error}=await supabase.auth.setSession(result.session);if(error)throw error;cloudMembership=await appMembership();if(!cloudMembership)throw Error('دسترسی مجموعه فعال نیست.');membershipCheckedAt=Date.now();void updateDeviceHeartbeat(cloudMembership).catch(()=>{});await render();}catch(error){if(message.isConnected)message.textContent=error.message||'ورود انجام نشد.';}finally{button.disabled=false;}};
  }else{
   const resumeButton=$('#resumeLastLayout');if(resumeButton)resumeButton.onclick=()=>{const recovered=readRecovery(cloudMembership);if(!recovered){toast('چیدمان قبلی در دسترس نیست.');return;}loadSceneRecord(recovered);virtualRequested=true;roomDesignOnLaunch=false;location.hash='studio';};
    $('#welcome').onclick=()=>{if(readRecovery(cloudMembership)&&!confirm('چیدمان جدید شروع شود؟ چیدمان اخیر با صحنه جدید جایگزین می‌شود.'))return;layout='empty';sceneMemory=null;activeSavedLayoutId=null;activeCloudSetId=null;activeCloudLayout=null;activeCloudColorway=null;virtualRequested=true;roomDesignOnLaunch=false;clearDraft();clearRecovery(cloudMembership);location.hash='studio';};
    $('#startRoomDesigner').onclick=()=>{if(readRecovery(cloudMembership)&&!confirm('طراحی اتاق جدید شروع شود؟ چیدمان اخیر با صحنه جدید جایگزین می‌شود.'))return;layout='empty';sceneMemory=null;activeSavedLayoutId=null;previewEnabled=false;clearDraft();clearRecovery(cloudMembership);roomDesignOnLaunch=true;location.hash='studio';};
  }
  return;
 }
 if(route==='spaces'){
  const rooms=[['living','پذیرایی','برای کنار هم بودن'],['dining','ناهارخوری','دور یک میز، کنار هم'],['dining','آشپزخانه','میز غذاخوری و دورهمی'],['bedroom','اتاق خواب','گوشه‌ای برای آرامش'],['office','فضای کار','جایی برای ایده‌های تازه']];
  try{await refreshCloudSets();}catch(error){console.warn('Catalog unavailable',error);toast('دریافت کتابخانه مدل‌ها انجام نشد.');}
  if(version!==routeVersion)return;
  if(activeCloudSetId&&!cloudSets.some(item=>item.id===activeCloudSetId))activeCloudSetId=null;
  const activeSet=cloudSets.find(item=>item.id===activeCloudSetId)||null;
  const variants=layoutOptions(space),saved=cloudMembership?.role==='branch'?[]:listCustomLayouts().filter(record=>record.room===space);
  app.innerHTML=`<section class="page rooms-page rooms-integrated">
  ${heading('چیدو / چیدمان','برای کدام فضا چیدمان می‌خواهی؟','یکی از طرح‌ها را انتخاب کن یا از یک فضای خالی شروع کن.','welcome')}
  <div class="cards room-choice" aria-label="دسته‌بندی چیدمان">
  ${rooms.map(([key,name,description])=>`<div class="room-tab-cell"><button type="button" class="card ${name===space?'selected':''}" data-space="${name}" aria-pressed="${name===space}">${svg(key)}<strong>${name}</strong><small>${description}</small></button><button type="button" class="room-tab-add" data-new-space="${name}" aria-label="ایجاد چیدمان جدید در ${name}">＋</button></div>`).join('')}
  </div>
  <section class="company-set-section">
   <div class="company-set-heading"><div><h3>ست‌های رسمی شرکت</h3><small>مجموعه‌های آماده‌شده و منتشرشده برای این حساب</small></div><span class="cloud-count">${cloudSets.length} ست</span></div>
   <div class="company-set-grid">${cloudSets.map(set=>`<button class="company-set-card ${set.id===activeCloudSetId?'selected':''}" data-cloud-set="${set.id}"><strong>${set.name}</strong><small>${set.products.length} محصول · ${set.layouts.length} چیدمان · ${set.colorways.length} رنگ‌بندی</small><span>انتخاب ست ←</span></button>`).join('')||'<div class="cloud-empty">هنوز ستی برای این شرکت منتشر نشده است.</div>'}</div>
  </section>
  ${activeSet?`<section class="company-set-detail"><div class="company-set-heading"><div><h3>${activeSet.name}</h3><small>${activeSet.description||'چیدمان‌ها و رنگ‌بندی‌های رسمی این ست'}</small></div><button data-cloud-set-clear>همه ست‌ها</button></div><div class="cloud-layout-grid">${activeSet.layouts.map(item=>`<button class="cloud-layout-card" data-cloud-layout="${item.id}"><strong>${item.name}</strong><small>${item.room} · ${item.capacity} نفر</small><span>بازکردن در AR ←</span></button>`).join('')||'<div class="cloud-empty">برای این ست هنوز چیدمان رسمی ذخیره نشده است.</div>'}</div>${cloudMembership?.role==='company_admin'?'<button class="cloud-new-layout" data-new-cloud-layout>＋ ساخت چیدمان رسمی جدید در AR</button>':'<button class="cloud-new-layout" data-request-cloud-layout>درخواست چیدمان جدید از مدیر شرکت</button>'}</section>`:''}
  ${saved.length&&!cloudSets.length?`<section class="saved-section"><h3>چیدمان‌های ذخیره‌شده</h3><div class="saved-layout-grid">
  ${saved.map(record=>`<div class="saved-plan-card"><button data-saved-layout="${record.id}" class="saved-plan-open"><div class="saved-plan-image">${savedPlanSvg(record.scene)}</div><strong>${record.name.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')}</strong></button><button class="saved-plan-delete" data-remove-layout="${record.id}" aria-label="حذف چیدمان ذخیره‌شده">×</button></div>`).join('')}
  </div></section>`:''}
  ${cloudSets.length?'':`<section class="preset-layouts"><h3 class="layout-section-title">چیدمان‌های ${space}</h3><div class="layout-feed">
  ${variants.map(({id,title,description})=>`<button class="layout-photo-card" data-layout="${id}"><div class="layout-image floor-plan-card">${layoutPreviewSvg(buildLayout({room:space,kind:id,capacity:peopleCount}))}</div><div class="layout-caption"><strong>${title}</strong><small>${description}</small><span>←</span></div></button>`).join('')}
  </div></section>`}</section>`;
  document.querySelectorAll('[data-cloud-set]').forEach(btn=>btn.onclick=()=>{activeCloudSetId=btn.dataset.cloudSet;activeCloudLayout=null;activeCloudColorway=null;render();});
  document.querySelectorAll('[data-cloud-set-clear]').forEach(btn=>btn.onclick=()=>{activeCloudSetId=null;activeCloudLayout=null;render();});
  document.querySelectorAll('[data-cloud-layout]').forEach(btn=>btn.onclick=()=>{
   const set=cloudSets.find(item=>item.id===activeCloudSetId),record=set?.layouts.find(item=>item.id===btn.dataset.cloudLayout);if(!set||!record)return;
   activeCloudSetId=set.id;activeCloudLayout=record;activeCloudColorway=null;space=record.room||space;peopleCount=Number(record.capacity)||5;layout=record.template_kind||'empty';
   if(record.scene_state)openLayoutForScanning(layout,{id:record.id,scene:record.scene_state,room:space,layout,capacity:peopleCount});
   else{sceneMemory=null;openLayoutForScanning(layout);}
  });
  document.querySelectorAll('[data-new-cloud-layout]').forEach(btn=>btn.onclick=()=>{if(cloudMembership?.role!=='company_admin')return;activeCloudLayout=null;activeCloudColorway=null;layout='empty';sceneMemory=null;openLayoutForScanning('empty');});
  document.querySelectorAll('[data-request-cloud-layout]').forEach(btn=>btn.onclick=()=>showArSheet('request-layout'));
  document.querySelectorAll('[data-space]').forEach(btn=>btn.onclick=()=>{space=btn.dataset.space;peopleCount=allowedCapacities(space)[0];render();});
  document.querySelectorAll('[data-new-space]').forEach(btn=>btn.onclick=()=>{space=btn.dataset.newSpace;peopleCount=allowedCapacities(space)[0];if(!activeCloudSetId&&cloudSets.length)activeCloudSetId=cloudSets[0].id;activeCloudLayout=null;activeCloudColorway=null;layout='empty';sceneMemory=null;openLayoutForScanning('empty');});
  document.querySelectorAll('[data-layout]').forEach(btn=>btn.onclick=()=>openLayoutForScanning(btn.dataset.layout));
  document.querySelectorAll('[data-saved-layout]').forEach(btn=>btn.onclick=()=>{const record=listCustomLayouts().find(x=>x.id===btn.dataset.savedLayout);if(record)openLayoutForScanning(record.layout||'empty',record);});
  document.querySelectorAll('[data-remove-layout]').forEach(btn=>btn.onclick=()=>{removeCustomLayout(btn.dataset.removeLayout);render();});
  return;
 }
 if(route==='layouts'){history.replaceState(null,'',location.pathname+location.search+'#spaces');return render();}
 if(route==='detail'){app.innerHTML=`<section class="page detail-page"><a class="back" href="#spaces">بازگشت ←</a><img class="detail-photo" src="assets/living.webp" alt="چیدمان مبلمان کرم در فضای نشیمن"><div class="dots"><i></i><i></i><i></i></div><h1>${layout==='social'?'چیدمان صمیمی':layout==='light'?'چیدمان سبک و روشن':'چیدمان کلاسیک ۱'}</h1><p>یک ایده برای ${space}؛ با ترکیبی از حجم‌های متنوع و رنگ‌های طبیعی.</p><p class="prototype-note">در پیش‌نمایش، مدل‌های منتشرشدهٔ مجموعه بارگذاری می‌شوند.</p><button id="continueLayout" class="primary">ادامهٔ چیدمان و ویرایش <span>→</span></button></section>`;$('#continueLayout').onclick=()=>location.hash='studio';return;}
 if(route==='entry'){history.replaceState(null,'',location.pathname+location.search+'#studio');return render({reuseCatalog:true});}
 if(route==='studio'&&pendingGalleryScene){const record=pendingGalleryScene;pendingGalleryScene=null;activeCloudSetId=null;activeCloudLayout=null;activeCloudColorway=null;loadSceneRecord(record);pendingGalleryView=record.view||null;virtualRequested=true;roomDesignOnLaunch=false;}
 if(route==='studio'){app.innerHTML=`<section class="ar-launch">
 <div id="viewport" class="viewport ar-launch-stage"></div>
 <section id="launchLoading" class="launch-loading" role="status"><strong id="launchStage">در حال بارگذاری ابزارهای چیدو…</strong><progress id="launchProgress" value="0" max="3"></progress><small>۱. موتور سه‌بعدی · ۲. ابزارها و صحنه · ۳. نشست واقعیت افزوده</small></section>
  <div class="launch-actions"><button id="startAR" class="primary" disabled>در حال بررسی واقعیت افزوده…</button><div class="launch-alternatives"><a href="#spaces">تغییر چیدمان</a><button id="preview3D" disabled>ورود به نمایش سه‌بعدی</button><button id="openRoomPlannerBefore">▣ طراحی اتاق</button></div></div>
 </section>`;
 try{
  if(!reuseCatalog){
   if(demoMode){await Promise.all([refreshCloudSets(),loadScene()]);}else if(roomDesignOnLaunch||virtualRequested&&!sceneMemory&&!readRecovery(cloudMembership)){
    // The CAD workspace must not wait for the showroom network/catalog request.
    void refreshCloudSets().then(()=>{if(version===routeVersion&&studio){minimap.syncRoomFields();if(arSheetMode==='add'||arSheetMode==='accessories')renderSetCatalog($('#arSheetContent'),$('#arSheetTitle'),arSheetMode);}})
      .catch(error=>{console.warn('Catalog warmup failed',error);if(version===routeVersion)toast('کتابخانه مبلمان فعلاً در دسترس نیست. نقشه همچنان قابل ویرایش است.');});
   }else try{await refreshCloudSets();}catch(error){console.warn('Catalog unavailable on scene entry',error);toast('کتابخانه کامل در دسترس نیست؛ صحنه باز می‌شود.');}
  }
  if(version!==routeVersion)return;
  await loadScene();if(version!==routeVersion)return;
  $('#launchProgress').value=1;$('#launchStage').textContent='موتور سه‌بعدی آماده شد؛ در حال ساخت ابزارها…';
  if(!demoMode&&!sceneMemory){const recovered=readRecovery(cloudMembership);if(recovered)loadSceneRecord(recovered);}
  const allowed=publishedCatalogIndexes(),safeScene=filterPublishedScene(sceneMemory,allowed);
  if(safeScene&&safeScene.items.length!==sceneMemory.items.length)throw Error('اطلاعات بعضی مدل‌های چیدمان در کتابخانه فعلی نیست؛ چیدمان اصلی دست‌نخورده باقی ماند.');
  let parked=studioCache.take(studioOwner());
  // Recreate only a parked scene whose source revision no longer matches the catalog.
  if(parked?.items?.some(m=>{const p=getCloudProduct(m.userData.index);return p&&p.asset_url&&m.userData.assetSource&&modelRevision(p.asset_url)!==modelRevision(m.userData.assetSource);})) {parked.destroy();parked=null;}
  if(parked){studio=parked;studio.resume($('#viewport'));}else studio=new Scene($('#viewport'),updateObjects);studio.ownerKey=studioOwner();studio.onFrame=liveRuntimeFrame;
  $('#startAR').hidden=false;$('#startAR').disabled=true;$('#launchLoading').hidden=false;$('#viewport').classList.toggle('show-preview',previewEnabled);$('#preview3D').textContent='ورود به نمایش سه‌بعدی';
  $('#launchProgress').value=2;$('#launchStage').textContent='ابزارها و صحنه آماده‌اند؛ در انتظار دوربین و نشست AR…';
  if(safeScene){if(!parked||sceneStateKey(safeScene)!==sceneStateKey(studio.exportState())){studio.clear();studio.restoreState(safeScene);}}
  else{layout='empty';studio.seed('empty',space,peopleCount);}
  persistDraft();
  studio.onEnd=()=>{
   try{
    if(activeLiveSession)void endLiveShare(true);
    resetWideViewControls();closeChidoMenu();minimap.collapse();setPhotoMode(false);closeArSheet();closeRoomCenterMode();
    $('#arDock').hidden=true;$('#objectQuick').hidden=true;$('#scanReadiness').hidden=true;
    $('#roomArControls').hidden=true;$('#arMaterialRail').hidden=true;closeArTVControls();
    $('#measureHint').hidden=true;$('#arMiniMap').hidden=true;$('#roomPlaceActions').hidden=true;$('#abInline').hidden=true;$('#arBottomActions').hidden=true;closeCalibrationKeypad();$('#arArchitectureActions').hidden=true;$('#arSurfaceActions').hidden=true;
   }catch(error){recordRuntimeError('exit-ui-error',error);console.warn('AR controls cleanup',error);}
    $('#overlay').classList.remove('room-design-offline','floor-ready');$('#overlay').hidden=true;
    roomWaitingForFloor=false;
    // Home navigation must run even if an optional AR tool failed to close.
    arStarting=false;pendingARSession=null;
    if(pendingGalleryScene){virtualRequested=true;queueMicrotask(()=>void render({reuseCatalog:true}));}
    else if(homeExitRequested)queueMicrotask(finishChidoHomeExit);
    else if(virtualRequested||returnToVirtual){virtualRequested=false;returnToVirtual=false;queueMicrotask(enterVirtualMode);}
    else queueMicrotask(()=>{
     // Tablet lock/unlock can terminate WebXR. Avoid the obsolete AR launch page.
     // Preserve the current scene and return to the layouts page.
     if(location.hash!=='#studio')return;
     persistDraft();
     virtualRequested=true;history.replaceState(null,'',location.pathname+location.search+'#studio');
     void render({reuseCatalog:true}).catch(error=>{
      console.error('Layouts navigation after XR ended failed',error);
     });
    });
   };
  studio.onPhotoTap=()=>{};
  studio.onHint=toast;
  studio.onTelevisionTap=()=>showRoomTVPicker();
  studio.onWideViewError=message=>{resetWideViewControls();toast(message);};
  studio.onWideViewReset=resetWideViewControls;
  studio.onRenderQualityChange=({level,fps,auto})=>{
   const label=$('#renderQualityStatus');if(!label)return;
   const stages=['کیفیت کامل','بلوم سبک','بلوم غیرفعال','رزولوشن افکت کاهش یافت'];
   label.textContent=(Number.isFinite(fps)&&fps>0?Math.round(fps).toLocaleString('fa-IR')+' FPS · ':'')+(stages[level]||stages[0])+(auto?' · خودکار':' · دستی');
  };
  studio.onWideViewProjection=projection=>{
   if($('#wideViewMode')?.value!=='ar')showWideProjection(projection);
  };
   studio.architecture.onSelectionChange=updateArchitectureSelection;
  studio.onLiveChange=reason=>{if(minimap.expanded)minimap.requestRender();if(reason==='drag'||reason==='spatial'||minimap.expanded)return;updateArchitectureSelection();updateSelectedMaterialRail();};
   studio.onABPosition=point=>{const el=$('#abInline');if(!point||!studio?.interactive||studio.photoMode||!studio.ruler.visible){el.hidden=true;return;}el.hidden=false;el.style.left=Math.max(72,Math.min(innerWidth-72,point.x))+'px';el.style.top=Math.max(88,Math.min(innerHeight-125,point.y))+'px';$('#abLengthButton').textContent='A—B · '+Math.round(studio.measurement().correctedCm).toLocaleString('fa-IR')+' cm ✎';};
  studio.onSelectionScreen=()=>{
    const quick=$('#objectQuick'),selected=studio?.selected;
    if(!quick)return;
    // Moving an already selected object changes its pose, not its controls or material list.
    if(studio.gesture?.moved&&['object','twist','art-handle'].includes(studio.gesture.kind))return;
    updateSetTools();const show=!!selected&&(minimap.expanded||!!studio.interactive&&studio.placed)&&!studio.photoMode&&!chidoMenuOpen&&!$('#chidoMenuHome').disabled&&$('#arToolSheet').hidden&&!studio.placementEnabled;
    quick.hidden=!show;
    if(!show){$('#arMaterialRail').hidden=true;return;}
    syncQuickMaterialButtons(selected);
    updateSelectedMaterialRail();
    $('#quickProps').title=selected.userData.index===7?'تنظیمات فرش':'ویژگی‌های آبجکت';
    $('#quickProps').setAttribute('aria-label',$('#quickProps').title);
    updateLampPowerControl();
    fitSelectionTools();
   };
  studio.debugView.onUpdate=()=>{if(debugEnabled)refreshDebugPanel();};
  studio.setMeasureHandler((m,awaitSecond)=>$('#measureReadout').textContent=awaitSecond?'نقطه دوم را روی کف لمس کن':m===null?'نقطه اول را روی کف لمس کن':m.toFixed(2)+' متر');
 }catch(error){
  // A rejected renderer or module import must not leave a camera session or loading overlay active.
  $('#overlay').hidden=true;
  $('#launchLoading').hidden=true;
  $('#launchStage').textContent='بارگذاری محیط سه‌بعدی ناموفق بود.';
  $('#viewport').textContent='محیط سه‌بعدی آماده نشد: '+(error?.message||'خطای نامشخص');
  const session=pendingARSession;pendingARSession=null;
  if(session)void Promise.resolve(session).then(s=>s?.end?.()).catch(()=>{});
  console.error(error);$('#startAR').disabled=false;$('#startAR').textContent='تلاش دوباره';$('#startAR').onclick=()=>void render({reuseCatalog:!demoMode});return;
 }
 bindCalibration('ar');
 $('#preview3D').disabled=false;$('#preview3D').onclick=()=>requestVirtualMode();
  $('#openRoomPlannerBefore').onclick=()=>openRoomPlanner();
  const openInitialPlan=roomDesignOnLaunch;
 if(roomDesignOnLaunch)roomDesignOnLaunch=false;
 const autoSession=pendingARSession;
 if(!autoSession&&!virtualRequested)await support();if(version!==routeVersion)return;
 $('#startAR').textContent=supported?'شروع اسکن کف و ورود به AR ↗':'بررسی دسترسی به AR';
 $('#startAR').disabled=false;$('#startAR').onclick=()=>startAR(false);
 if(demoMode&&virtualRequested&&!sceneMemory){virtualRequested=false;enterVirtualMode();try{const {demoStarter}=await import('./demo-client.js');const set=demoStarter(cloudSets);if(!set)throw Error('ست عمومی منتشرشده در دسترس نیست.');studio.presetControllerId=insertSet(studio,set,publishedCatalogIndexes());activeCloudSetId=set.id;studio.select(null);updateCloudControls();studio.fitVirtual?.();const {mountDemoTour}=await import('./demo-tour.js?v=20261227demo5');demoTour=mountDemoTour(()=>studio);}catch(error){toast(error.message||'بارگذاری چیدمان دمو ناموفق بود.');}return;}
 if(virtualRequested){if(autoSession){pendingARSession=null;await Promise.resolve(autoSession).then(s=>s?.end?.()).catch(()=>{});}virtualRequested=false;enterVirtualMode();}else if(autoSession){pendingARSession=null;$('#startAR').hidden=true;void startAR(false,autoSession);}else{$('#launchLoading').hidden=true;if(openInitialPlan)openRoomPlanner();else if(!supported)enterVirtualMode();}
 return;}
 if(route==='gallery'){
 app.innerHTML=`<section class="page">${heading('گالری من','گالری من','عکس‌ها و چیدمان‌های ذخیره‌شده','welcome')}<div class="no-print">${uploadControl()}</div><div class="notice">عکس و کد چیدمان در همین دستگاه ذخیره می‌شوند. با پاک کردن داده‌های سایت حذف خواهند شد.</div><div id="images" class="images"></div></section>${footer()}`;
 $('#upload').onchange=uploadFiles;
 try{const list=(await visibleGalleryPhotos()).sort((a,b)=>b.date-a.date);if(version!==routeVersion)return;const host=$('#images');if(!list.length){host.className='empty-gallery';host.innerHTML=`${svg('gallery')}<h2>هنوز عکسی ثبت نشده است.</h2><a href="#studio" class="back">شروع چیدمان ←</a>`;}else for(const p of list){const url=URL.createObjectURL(p.blob);photoURLs.push(url);const el=document.createElement('article');el.className='image-card';const img=document.createElement('img');img.src=url;img.alt='عکس چیدو';const preview=document.createElement('a');preview.href=url;preview.target='_blank';preview.rel='noopener';preview.append(img);const date=document.createElement('p');date.textContent=new Date(p.date).toLocaleString('fa-IR');const actions=document.createElement('div');actions.className='gallery-photo-actions';if(p.sceneRecord?.scene){const reopen=document.createElement('button');reopen.type='button';reopen.textContent='باز کردن سه‌بعدی';reopen.onclick=()=>openGalleryScene(p);actions.append(reopen);}const share=document.createElement('button');share.type='button';share.textContent='اشتراک‌گذاری';share.onclick=()=>shareGalleryPhoto(p);const del=document.createElement('button');del.type='button';del.textContent='حذف';del.onclick=async()=>{if(!confirm('عکس و چیدمان مرتبط حذف شوند؟'))return;try{await removePhoto(p.id);render();}catch{toast('حذف تصویر انجام نشد.');}};actions.append(share,del);el.append(preview,date,actions);host.append(el);}}
 catch{$('#images').textContent='دسترسی به گالری ممکن نیست.';}updateCount();return;}
 if(route==='invoice'){const total=savedItems.reduce((s,m)=>s+m.price,0);app.innerHTML=`<section class="page">${heading('برآورد اولیه','پیش‌فاکتور آزمایشی','فقط برای بررسی تجربهٔ انتخاب؛ فاقد اعتبار خرید.','studio')}<div class="invoice"><div class="page-heading"><a class="brand" href="#welcome">CHIDO</a><span class="step">${new Date().toLocaleDateString('fa-IR')}<br>واحد: تومان</span></div><table><thead><tr><th>حجم نمونه</th><th>رنگ</th><th>تعداد</th><th>مبلغ فرضی</th></tr></thead><tbody>${savedItems.map(m=>`<tr><td>${m.name||'قطعه'} ${fa(m.id)}</td><td><span style="display:inline-block;width:18px;height:18px;border-radius:50%;background:${m.color}"></span></td><td>۱</td><td>${fa(m.price)}</td></tr>`).join('')||'<tr><td colspan="4">هنوز باکسی انتخاب نشده است.</td></tr>'}</tbody><tfoot><tr><td colspan="3">جمع آزمایشی</td><td>${fa(total)} تومان</td></tr></tfoot></table><p>قیمت‌ها کاملاً فرضی‌اند. مالیات، ارسال و خدمات محاسبه نشده است. این صفحه سفارش یا پرداخت ایجاد نمی‌کند.</p></div><button id="print" class="primary no-print" style="margin-top:20px">چاپ / دریافت PDF</button></section>${footer()}`;$('#print').onclick=()=>window.print();return;}
 location.hash='welcome';
}
let arSheetMode=null;
$('#arSettingsBin').append($('#arSettings'));
function closeArSheet(){
 const header=$('#arPresetHeader');header.replaceChildren();header.hidden=true;
 document.querySelector('#roomPropertyKeypad')?.remove();
 const settings=$('#arSettings');if(settings.parentElement===$('#arSheetContent'))$('#arSettingsBin').append(settings);
 settings.open=false;settings.hidden=true;
 $('#arToolSheet').hidden=true;$('#arToolSheet').classList.remove('set-catalog-sheet','set-preset-sheet','accessory-catalog','scene-catalog');arSheetMode=null;
 if(studio?.architecture?.mode&&!studio?.photoMode)$('#arArchitectureActions').hidden=false;
 studio?.setPlacementEnabled(false);if(minimap.expanded)studio?.onSelectionScreen?.();
}
// A preset set is an initial layout, never a permission boundary for the catalog.
function publishedCatalogIndexes(){if(!cloudMembership)return new Set();return new Set([...showroomIndexes,...cloudSets.flatMap(set=>(set.products||[]).filter(isSetMember).map(p=>Number(p.catalog_index)))]);}
function getActiveCloudSet(){return cloudSets.find(item=>item.id===activeCloudSetId)||null;}
function updateCloudControls(){
 const hasSet=!!activeCloudSetId||!!studio?.setControllers?.size,manager=cloudMembership?.role==='company_admin';updateSetTools();
 const save=$('#arBottomSave'),open=$('#arBottomOpen'),color=$('#arColorwayTool'),share=$('#arShareSession');
 if(save)save.hidden=!(manager&&hasSet);
 if(open){open.hidden=!hasSet;open.textContent='چیدمان‌های رسمی';}
 if(color)color.hidden=!hasSet;
 if(share)share.hidden=true;
 const menuSave=$('#chidoMenuSave'),menuSaved=null;
 if(menuSave)menuSave.hidden=!(manager&&hasSet);
 if(menuSaved)menuSaved.hidden=!hasSet;
}
async function applyCloudColorway(record){
 if(!studio||!record)return;
 const map=record.material_map||{};
 if(map.version===2){try{const count=await applyInstanceMaterialMap(studio,map);activeCloudColorway=record;toast(count?'رنگ‌بندی روی نمونه‌های مربوط در صحنه اعمال شد.':'آبجکت‌های این رنگ‌بندی در صحنه نیستند.');}catch(error){toast(error.message||'بارگذاری متریال کامل نشد.');}return;}
 let changed=0;
 for(const mesh of studio.items){
  const spec=map[String(mesh.userData.index)];if(!spec)continue;
  if(spec.fabric&&[22,23,24].includes(mesh.userData.index))studio.setSofaFabric(spec.fabric,mesh);
  else if(spec.color)studio.tintItem(mesh,spec.color);
  changed++;
 }
 activeCloudColorway=record;
 if(changed)studio.changed();
 if(changed)toast('رنگ‌بندی «'+record.name+'» اعمال شد؛ این تغییر هنوز ذخیره نشده است.');
 else toast('آبجکت‌های مربوط به این رنگ‌بندی در صحنه نیستند.');
}
function currentMaterialMap(){return instanceMaterialMap(studio?.items||[]);}
function liveSceneKey(state){return JSON.stringify({items:state.items.map(({position,rotation,hidden,...item})=>item),architecture:state.architecture,spatial:state.spatial,whiteFloor:state.whiteFloor,cloudProducts:state.cloudProducts,liveMaterials:state.liveMaterials});}
function scheduleLiveScenePublish(urgent=false){
 if(!activeLiveSession||!studio||!liveHost.isAllowed(activeLiveSession.id))return;
 if(liveSceneTimer)return;
 const wait=Math.max(0,(urgent?40:100)-(performance.now()-lastLiveSceneSent));
 liveSceneTimer=setTimeout(()=>{
  liveSceneTimer=null;
  if(!activeLiveSession||!studio||!liveHost.isAllowed(activeLiveSession.id))return;
  lastLiveSceneSent=performance.now();
  liveHost.publishCurrentScene();

 },wait);
}
function liveRuntimeFrame(time){liveCameraFrame(time);}
function liveCameraFrame(time){
 if(!activeLiveSession||!studio?.interactive||!liveHost.isAllowed(activeLiveSession.id))return;
 const cameraInterval=1000/20,transformInterval=1000/15;
 const dueBroadcast=time-lastLiveCameraSent>=cameraInterval,dueTransforms=time-lastLiveTransformsSent>=transformInterval;
 if(!dueBroadcast&&!dueTransforms)return;
 const state=liveHost.packet(studio.cameraSnapshot());
 if(dueBroadcast){lastLiveCameraSent=time-(time-lastLiveCameraSent)%cameraInterval;liveHost.broadcastPose(state);}
 if(dueTransforms){lastLiveTransformsSent=time-(time-lastLiveTransformsSent)%transformInterval;liveHost.broadcastTransforms(liveHost.packet({timestamp:state.timestamp,items:studio.items.map(mesh=>({id:mesh.userData.id,index:mesh.userData.index,position:mesh.position.toArray(),rotation:mesh.rotation.y,hidden:!!mesh.userData.hidden}))}));}
}
async function ensureLivePublisher(){if(!demoMode)await liveHost.poll();}
async function endLiveShare(silent=false){
 // Leaving AR/virtual mode pauses scene delivery; consent survives until explicit stop.
 if(!silent&&liveHost){await liveHost.end();toast('نمایش زنده پایان یافت.');}
}
async function refreshCloudSets({force=false}={}){
 if(demoMode){const {demoCatalog}=await import('./demo-client.js');const result=await demoCatalog({force});cloudSets=result.sets;demoLibrary=[];registerCloudProducts(result.products,{unified:true});showroomIndexes=new Set(result.products.map(p=>Number(p.catalog_index)));catalogOwner=studioOwner();catalogRefreshAt=Date.now();repaintOpenCatalog();return;}
 if(!cloudMembership)return;
 if(refreshingCatalog)return refreshingCatalog;
 if(!force&&catalogRefreshAt&&Date.now()-catalogRefreshAt<(cloudSets.length?NETWORK_RETRY_MS:15000))return;
 const member=cloudMembership,owner=ownerKey(member);
 const restore=async()=>{if(catalogOwner===owner)return;const r=await validRecord(undefined,getDevice());if(!r||r.owner!==owner)throw Error('کتابخانه آفلاین معتبر در دسترس نیست.');if(ownerKey(cloudMembership)!==owner)return;const data=restoreCatalog(r);cloudSets=data.sets;demoLibrary=data.demo;showroomIndexes=new Set(data.indexes||[]);catalogOwner=r.owner;};
 catalogLoadError='';
 refreshingCatalog=(async()=>{
  if(navigator.onLine===false){await restore();return;}
  // An earlier failed request is not a permanent offline mode.
  if(offlineAccess){
   const recovered=await appMembership();membershipCheckedAt=Date.now();
   if(!recovered||ownerKey(recovered)!==owner)return;
   if(offlineAccess){await restore();return;}
  }
  try{
   const startedAt=Date.now(),beforeFetch=presetRevision,previous=await readRecord().catch(()=>null);
   let sets=await withNetworkDeadline(loadCompanySets(member.company_id,{register:false,sign:false,includeGeneral:true}),20000),demo=[];
   if(ownerKey(cloudMembership)!==owner)return;
   let unified;
   try{unified=await withNetworkDeadline(loadUnifiedCatalogV3({membership:member,sets,includeMaterials:false,signModels:false}),25000);}
   catch(error){
    if(ownerKey(cloudMembership)!==owner)return;
    // Fetch the signed, account-scoped set catalog even when the unified
    // catalog or manifest is temporarily unavailable.
    sets=await withNetworkDeadline(loadCompanySets(member.company_id,{register:false,includeGeneral:true}),25000);
    if(ownerKey(cloudMembership)!==owner)return;
    const cached=previous?.owner===owner?previous.catalog?.unified:null;
    const assigned=new Set(sets.flatMap(s=>s.products||[]).map(p=>Number(p.catalog_index)));
    const byIndex=new Map(sets.flatMap(s=>s.products||[]).map(p=>[Number(p.catalog_index),p]));
    // Retain only already authorized shared accessories from this account's
    // previous cache; never restore deleted/unassigned furniture.
    for(const p of cached?.products||[])if(!assigned.has(Number(p.catalog_index))&&p.metadata?.chido_placement_kind==='accessory'&&p.metadata?.show_all_companies===true)byIndex.set(Number(p.catalog_index),p);
    unified={products:[...byIndex.values()],materials:null,manifestRows:cached?.manifestRows||[]};
    registerCloudProducts(unified.products,{unified:true});console.warn('Unified catalog unavailable; using signed company sets',error);
   }
   if(ownerKey(cloudMembership)!==owner)return;
   if(beforeFetch!==presetRevision){catalogRefreshAt=0;return;}
   // Publish exactly the data which will be restored when the connection is lost.
   const canonical=new Map(unified.products.map(p=>[Number(p.catalog_index),p]));
   sets=sets.map(s=>({...s,products:(s.products||[]).map(p=>canonical.get(Number(p.catalog_index))?{...p,...canonical.get(Number(p.catalog_index))}:p)}));
   cloudSets=sets;demoLibrary=demo;showroomIndexes=new Set(unified.products.map(p=>Number(p.catalog_index)));catalogOwner=owner;catalogRefreshAt=Date.now();catalogLoadError='';
   repaintOpenCatalog();
   const catalog={sets,demo,unified};
   void refreshCloudMaterialsV3({membership:member}).then(()=>{if(ownerKey(cloudMembership)===owner)studio?.retryMissingMaterials?.();}).catch(error=>console.warn('Independent palette refresh unavailable',error));
    try{const saved=await persistAuthorizedCatalog(member,catalog,startedAt);if(saved&&previous?.owner===owner){const {refreshCachedModelRevisions}=await import('./model-asset-cache.js?v=20261220live10');const changed=await refreshCachedModelRevisions(previous,saved,unified.products);if(changed.some(p=>!p.updated))toast('بعضی نسخه‌های جدید مدل‌ها هنوز دریافت نشده‌اند.');}}catch(error){console.warn('Offline catalog persistence failed',error);toast('ذخیره اطلاعات برای استفاده آفلاین انجام نشد.');}
   void flushPresetQueue();
   const set=getActiveCloudSet();if(set){activeCloudLayout=set.layouts.find(x=>x.id===activeCloudLayout?.id)||activeCloudLayout;activeCloudColorway=set.colorways.find(x=>x.id===activeCloudColorway?.id)||activeCloudColorway;}
  }catch(error){
   if(ownerKey(cloudMembership)!==owner)return;
   catalogRefreshAt=0;catalogLoadError=String(error?.message||'دریافت کتابخانه ناموفق بود');
   if(!temporaryNetworkError(error))throw error;
   await restore();
   if(!cloudSets.length)throw error;
  }
 })().finally(()=>{refreshingCatalog=null;if(ownerKey(cloudMembership)===owner)repaintOpenCatalog();});
 return refreshingCatalog;
}
let setCatalogTab='living';
const SET_TABS=[['living','نشیمن'],['bedroom','خواب'],['dining','ناهارخوری'],['office','اداری'],['accessories','اکسسوری'],['other','متفرقه']];
const escSet=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function setCategory(set){
 const explicit=String(set.category||'').trim().toLowerCase();
 if(SET_TABS.some(t=>t[0]===explicit))return explicit;
 const name=String(set.name||''),hint=explicit+' '+String(set.layouts?.[0]?.room||'');
 if(/متفرقه|other|misc/i.test(name+' '+explicit))return 'other';
 if(/خواب|تخت|bedroom/i.test(name+' '+explicit))return 'bedroom';
 if(/ناهار|نهار|dining/i.test(name+' '+explicit))return 'dining';
 if(/اداری|office|workspace/i.test(name+' '+explicit))return 'office';
 if(/اکسسوری|فرش|آباژور|چراغ|گلدان|دکوری|accessor|decor|rugs|wall-art/i.test(name+' '+explicit))return 'accessories';
 if(/نشیمن|پذیرایی|مبلمان|مبل|living|seating|low-tables/i.test(name+' '+explicit))return 'living';
 if(/خواب|bedroom/i.test(hint))return 'bedroom';
 if(/ناهار|نهار|dining/i.test(hint))return 'dining';
 if(/اداری|office|workspace/i.test(hint))return 'office';
 const types=(set.products||[]).map(p=>p.category||categoryForIndex(Number(p.catalog_index)));
 const map={seating:'living','low-tables':'living',bedroom:'bedroom',dining:'dining',workspace:'office',decor:'accessories',rugs:'accessories','wall-art':'accessories'};
 const scores=SET_TABS.map(([id])=>[id,types.filter(t=>map[t]===id).length]).sort((a,b)=>b[1]-a[1]);
 return scores[0]?.[1]?scores[0][0]:'other';
}
function visibleSetProducts(set,allowed){return [...new Set((set.products||[]).filter(isSetMember).map(p=>Number(p.catalog_index)))].filter(i=>allowed.has(i));}
const ACCESSORY_TABS=[['rug','فرش'],['lamp','آباژور'],['vase','گلدان'],['sculpture','مجسمه']];
let accessoryTab='rug';
function accessoryCategory(index){const p=getCloudProduct(index)||getCloudProductInfo(index),m=p?.metadata||{};if(m.chido_placement_kind==='set'||(m.chido_placement_kind==='standalone'&&m.catalog_category!=='accessories'))return null;if(m.chido_placement_kind==='accessory'&&ACCESSORY_TABS.some(t=>t[0]===m.accessory_category))return m.accessory_category;const name=[p?.name,libraryModel(index)?.name,catalogImages[index]?.[0],m.category,m.subcategory,m.type,m.kind].filter(Boolean).join(' ');if(categoryForIndex(index)==='rugs'||/فرش|\brug\b|carpet/i.test(name))return 'rug';if(isLamp(index)||/آباژور|چراغ|lamp|lighting/i.test(name))return 'lamp';if(index===4||/گلدان|vase|planter/i.test(name))return 'vase';if(/مجسمه|تندیس|sculpture|statue|figurine/i.test(name))return 'sculpture';return null;}
// Cross-origin image requests must be CORS-readable to enter the account cache.
const thumbRenewals=new Map(),renewedThumbnails=new Map();
function thumbnailIdentity(value){
 try{const u=new URL(value,location.href);if(!u.pathname.startsWith('/storage/v1/object/sign/chido-assets/images/'))return '';return u.origin+u.pathname+'?v='+(u.searchParams.get('v')||'');}catch{return '';}
}
function catalogThumbnailMarkup(value,alt='',size=''){
 const identity=thumbnailIdentity(value),key=ownerKey(cloudMembership)+'|'+identity;
 const renewed=identity&&renewedThumbnails.get(key);
 const url=renewed&&renewed.until>Date.now()?renewed.url:value;
 return '<img '+(identity?'crossorigin="anonymous" data-chido-thumbnail="1" ':'')+'src="'+escSet(url)+'" '+size+' loading="lazy" decoding="async" alt="'+alt+'">';
}
document.addEventListener('error',event=>{
 const img=event.target;
 if(img?.tagName!=='IMG'||!img.dataset.chidoThumbnail||img.dataset.thumbRetried||navigator.onLine===false)return;
 const owner=ownerKey(cloudMembership),url=img.src,identity=thumbnailIdentity(url);
 if(!owner||!identity)return;
 img.dataset.thumbRetried='1';
 const key=owner+'|'+identity;
 let task=thumbRenewals.get(key);
 if(!task){
  task=renewProductThumbnail(url).then(fresh=>{if(ownerKey(cloudMembership)===owner)renewedThumbnails.set(key,{url:fresh,until:Date.now()+55*60000});return fresh;}).finally(()=>thumbRenewals.delete(key));
  thumbRenewals.set(key,task);
 }
 void task.then(fresh=>{if(img.isConnected&&ownerKey(cloudMembership)===owner)img.src=fresh;}).catch(error=>console.warn('Thumbnail renewal unavailable',error));
},true);
function setTile(index){const p=getCloudProduct(index)||getCloudProductInfo(index),name=escSet(index===1000?SHEEN_CHAIR_SAMPLE.name:p?.name||libraryModel(index)?.name||catalogImages[index]?.[0]||'مدل'),thumb=p?.thumbnail_url||libraryThumbnail(index)||(index<32||index===1000?'assets/chido/thumbs/'+index+'.jpg':'');return '<button type="button" class="set-product-tile" title="'+name+'" aria-label="'+name+'" data-set-product="'+index+'">'+(thumb?catalogThumbnailMarkup(thumb):'<span class="set-model-icon">◈</span>')+'</button>';}
function renderSetCatalog(body,title,mode){
 title.textContent=mode==='accessories'?'اکسسوری':'افزودن محصول';$('#arToolSheet').classList.add('set-catalog-sheet');$('#arToolSheet').classList.toggle('accessory-catalog',mode==='accessories');studio.setPlacementEnabled(!studio.virtualMode&&!minimap.expanded);
 if(mode==='accessories'){renderAccessories(body);return;}
 if(!SET_TABS.some(t=>t[0]===setCatalogTab))setCatalogTab='living';
 body.innerHTML='<div class="set-tabs">'+SET_TABS.map(t=>'<button type="button" data-set-tab="'+t[0]+'" class="'+(setCatalogTab===t[0]?'selected':'')+'">'+t[1]+'</button>').join('')+'</div><div class="set-catalog-rows"></div>';
 const holder=body.querySelector('.set-catalog-rows');
 function populate(){
  const tab=SET_TABS.find(t=>t[0]===setCatalogTab)||SET_TABS[0],allowed=publishedCatalogIndexes();
  const candidates=cloudSets.filter(s=>setCategory(s)===tab[0]&&visibleSetProducts(s,allowed).length);
  // Legacy demo memberships can still contain a copy of the public set.
  // Show the public copy once; leave real companies' own sets and saved IDs intact.
  const signature=s=>visibleSetProducts(s,allowed).sort((a,b)=>a-b).join(',');
  const legacyDemo=['chido-demo','chido-demo-20261106'].includes(cloudMembership?.company?.slug||cloudMembership?.companies?.slug);
  const publicSets=candidates.filter(s=>s.catalog_scope==='general'),publicSignatures=new Set(publicSets.map(signature)),seenIds=new Set();
  const sets=candidates.filter(s=>{
   if(seenIds.has(s.id))return false;
   seenIds.add(s.id);
   return !(s.catalog_scope!=='general'&&publicSignatures.has(signature(s))&&(legacyDemo||publicSets.some(p=>p.name===s.name&&signature(p)===signature(s))));
  });
  const assigned=new Set(cloudSets.flatMap(s=>visibleSetProducts(s,allowed)));
  const shared=[...allowed].filter(i=>!assigned.has(i)&&(!libraryHidden(i)||getCloudProductInfo(i)?.status==='live')&&productDisplayCategory(getCloudProductInfo(i)||getCloudProduct(i)||{category:categoryForIndex(i)})===tab[0]);
  const rows=sets.map((set,i)=>{
   const indexes=visibleSetProducts(set,allowed);
   return '<section class="set-catalog-row" aria-label="'+escSet(set.name)+'"><div class="set-row-title"><button type="button" title="'+escSet(set.name)+'" aria-label="تمام ست '+escSet(set.name)+'" data-whole-set="'+i+'">تمام ست</button></div><div class="set-product-strip">'+indexes.map(setTile).join('')+'</div></section>';
  });
  for(let start=0;start<shared.length;start+=5){rows.push('<section class="set-catalog-row" aria-label="محصولات مستقل"><div class="set-row-title"><strong>تکی</strong></div><div class="set-product-strip">'+shared.slice(start,start+5).map(setTile).join('')+'</div></section>');}
  holder.innerHTML=rows.join('')||(refreshingCatalog?'<p class="set-empty" role="status">در حال دریافت ست‌های مجموعه…</p>':catalogLoadError?'<p class="set-empty">دریافت کتابخانه کامل نشد. <button type="button" data-retry-catalog>تلاش دوباره</button></p>':'<p class="set-empty">محصولی در این دسته منتشر نشده است.</p>');
  const retry=holder.querySelector('[data-retry-catalog]');if(retry)retry.onclick=()=>{void refreshCloudSets({force:true}).catch(e=>toast(e.message||'دریافت کتابخانه ناموفق بود.'));repaintOpenCatalog();};
  body.querySelectorAll('[data-set-tab]').forEach(b=>b.classList.toggle('selected',b.dataset.setTab===setCatalogTab));
  holder.querySelectorAll('[data-set-product]').forEach(b=>b.onclick=()=>{const index=Number(b.dataset.setProduct);if(studio.items.length>=MAX_SCENE_ITEMS){toast('ظرفیت صحنه تکمیل شده است.');return;}if(!publishedCatalogIndexes().has(index))return;try{if(minimap.expanded)minimap.checkpoint();const m=studio.addAtMarker(index,{center:studio.virtualMode||minimap.expanded});if(!m){toast('فضای کافی نیست.');return;}toast('محصول اضافه شد.');}catch(error){toast(error.message||'افزودن محصول انجام نشد.');}});
  holder.querySelectorAll('[data-whole-set]').forEach(b=>b.onclick=async()=>{if(b.disabled)return;b.disabled=true;const current=studio,source=sets[Number(b.dataset.wholeSet)],set={...source,layouts:pendingPresets(source,true),colorways:pendingPresets(source,false)};try{if(minimap.expanded)minimap.checkpoint();normalizeSetControllers(current);const existing=[...(current.setControllers||[])].some(([,ref])=>ref.userData.setId===set.id);const id=insertSet(current,set,publishedCatalogIndexes());current.presetControllerId=id;closeArSheet();updateCloudControls();if(existing){showArSheet('set-layouts');return;}toast('کل ست اضافه شد.');const color=defaultColorway(set);if(color&&studio===current)await applySetColor(current,{id,setId:set.id,members:members(current,id)},color);}catch(error){toast(error.message||'افزودن ست انجام نشد.');}finally{b.disabled=false;}});
 }
 body.querySelectorAll('[data-set-tab]').forEach(b=>b.onclick=()=>{setCatalogTab=b.dataset.setTab;holder.scrollTop=0;populate();});populate();
}
function renderAccessories(body){
 const tabs=ACCESSORY_TABS;
 body.innerHTML='<div class="set-tabs">'+tabs.map(([id,label])=>'<button type="button" data-accessory-tab="'+id+'">'+label+'</button>').join('')+'</div><div class="accessory-strip set-product-strip"></div>';
 const strip=body.querySelector('.accessory-strip');
 function populate(){
  const indexes=[...publishedCatalogIndexes()].filter(i=>(!libraryHidden(i)||getCloudProductInfo(i)?.status==='live')&&accessoryCategory(i)===accessoryTab);
  strip.innerHTML=indexes.map(setTile).join('')||'<p class="set-empty">مدلی در این دسته منتشر نشده است.</p>';
  strip.scrollLeft=0;
  body.querySelectorAll('[data-accessory-tab]').forEach(b=>b.classList.toggle('selected',b.dataset.accessoryTab===accessoryTab));
  strip.querySelectorAll('[data-set-product]').forEach(b=>b.onclick=()=>{const index=Number(b.dataset.setProduct);if(studio.items.length>=MAX_SCENE_ITEMS){toast('ظرفیت صحنه تکمیل شده است.');return;}if(!publishedCatalogIndexes().has(index))return;try{if(minimap.expanded)minimap.checkpoint();if(!studio.addAtMarker(index,{center:studio.virtualMode||minimap.expanded}))throw Error('فضای کافی نیست.');toast('اکسسوری اضافه شد.');}catch(error){toast(error.message||'افزودن اکسسوری انجام نشد.');}});
 }
 body.querySelectorAll('[data-accessory-tab]').forEach(b=>b.onclick=()=>{accessoryTab=b.dataset.accessoryTab;populate();});populate();
}
// Account-scoped durable outbox: render immediately, then confirm on the server.
const presetFlights=new Map();
let presetRevision=0;
function presetQueueKey(){const owner=cloudMembership?.role==='company_admin'&&ownerKey(cloudMembership);return owner?'chido:presets:outbox:v1:'+owner:null;}
function readPresetQueue(key=presetQueueKey()){if(!key)return [];try{return JSON.parse(localStorage.getItem(key)||'[]')||[];}catch{return [];}}
function writePresetQueue(key,rows){if(!key)throw Error('حساب مدیر فعال نیست.');localStorage.setItem(key,JSON.stringify(rows));}
function pendingPresets(set,layouts){
 const server=(layouts?set.layouts:set.colorways)||[],rows=new Map(server.map(r=>[r.id,r]));
 for(const q of readPresetQueue())if(q.kind===(layouts?'layout':'color')&&q.setId===set.id)
  rows.set(q.id,{...q.record,id:q.id,syncPending:true,syncError:q.error||''});
 return [...rows.values()];
}
function enqueuePreset(kind,setId,payload,record){const key=presetQueueKey(),id=payload.layoutId||payload.colorwayId||crypto.randomUUID();
 if(readPresetQueue(key).some(q=>q.id===id))throw Error('ثبت تغییر قبلی هنوز تمام نشده است.');
 const entry={id,kind,setId,payload,record:{...record,id,status:'published'},error:''};writePresetQueue(key,[...readPresetQueue(key),entry]);return entry;}
function refreshPresetUI(){if((arSheetMode==='set-layouts'||arSheetMode==='set-colors')&&!$('#arToolSheet').hidden)renderSetPresets($('#arSheetContent'),$('#arSheetTitle'),arSheetMode);}
async function flushPresetQueue(){
 const key=presetQueueKey();if(!key||!cloudSets.length||navigator.onLine===false||!readPresetQueue(key).length)return;if(presetFlights.has(key))return presetFlights.get(key);
 const task=(async()=>{
  for(const entry of readPresetQueue(key)){
   if(presetQueueKey()!==key||navigator.onLine===false)break;
   try{
    if(!cloudSets.some(s=>s.id===entry.setId))throw Error('ست در فهرست فعال نیست.');
    const save=entry.kind==='layout'?saveOfficialLayout:saveOfficialColorway;
    const result=await withNetworkDeadline(save({...entry.payload,clientId:entry.id}),15000);
    if(presetQueueKey()!==key)break;
    const set=cloudSets.find(x=>x.id===entry.setId),field=entry.kind==='layout'?'layouts':'colorways';
    if(!set)throw Error('ست هنوز بارگذاری نشده است.');
    presetRevision++;
    set[field]=[...(set[field]||[]).filter(x=>x.id!==result.id),result];
    await cachePresets(ownerKey(cloudMembership),[set]);
    if(presetQueueKey()!==key)break;
    writePresetQueue(key,readPresetQueue(key).filter(q=>q.id!==entry.id));
   }catch(error){const message=error?.message||'ثبت سرور ناموفق بود.';writePresetQueue(key,readPresetQueue(key).map(q=>q.id===entry.id?{...q,error:message}:q));}
  }
  if(presetQueueKey()===key&&!document.querySelector('.preset-save-form:not([hidden])')){
   refreshPresetUI();
   const status=document.querySelector('.preset-content [role="status"]');
   if(status&&!readPresetQueue(key).length)status.textContent='ثبت روی سرور انجام شد.';
  }
 })().finally(()=>{presetFlights.delete(key);if(presetQueueKey()===key&&readPresetQueue(key).some(q=>!q.error)&&navigator.onLine!==false)queueMicrotask(()=>void flushPresetQueue());});
 presetFlights.set(key,task);return task;
}
window.addEventListener('online',()=>void flushPresetQueue());
window.addEventListener('focus',()=>void flushPresetQueue());
window.setInterval(()=>{if(!document.hidden&&navigator.onLine!==false)void flushPresetQueue();},60000);
function currentPresetInstance(){
 normalizeSetControllers(studio);
 const selected=selectedSet(studio),refs=studio?.setControllers;
 if(!refs?.size)return null;
 return controllerInstance(studio,studio.presetControllerId)||controllerInstance(studio,selected?.id)||controllerInstance(studio,refs.keys().next().value);
}
function updateSetTools(){const hasSet=!!(activeCloudSetId||studio?.setControllers?.size),canSave=hasSet&&cloudMembership?.role==='company_admin';for(const id of ['#chidoMenuSave','#arBottomSave']){const button=$(id);if(button)button.hidden=!canSave;}const open=$('#arBottomOpen');if(open)open.hidden=!hasSet;const bar=$('#setInstanceTools');if(bar)bar.hidden=true;}
function setColorPreview(record){const map=record.material_map||{},items=Array.isArray(map.items)?map.items:Object.values(map).filter(x=>x&&typeof x==='object'),swatches=[];for(const item of items){
 const oldFabric={creme:'creme',dark:'dark',gray:'gray'}[item.fabric];
 if(oldFabric&&!Object.keys(item.materialSlotStyles||{}).length)swatches.push({url:'assets/chido/'+oldFabric+'-fabric.jpg'});
 for(const style of [...Object.values(item.materialStyles||{}),...Object.values(item.materialSlotStyles||{})]){if(style?.source?.startsWith('cloud:')){const sw=getCloudMaterialSwatch(style.source.slice(6));if(sw)swatches.push({color:sw.hexColor,url:sw.colorOnly?'':sw.thumbUrl||sw.albedoUrl});}}if(/^#[0-9a-f]{6}$/i.test(item.tint||item.color||''))swatches.push({color:item.tint||item.color});}const distinct=[...new Map(swatches.map(s=>[(s.url||'')+(s.color||''),s])).values()].slice(0,5);return distinct.length?'<span class="set-color-chips">'+distinct.map(s=>'<i style="background:'+(/^#[0-9a-f]{6}$/i.test(s.color||'')?s.color:'#c9c2b4')+'">'+(s.url?'<img src="'+escSet(s.url)+'" alt="" loading="lazy">':'')+'</i>').join('')+'</span>':'<span class="set-color-preview">رنگ اصلی</span>';}
// Wheel input over the panel belongs to the panel, not the 3D camera.
$('#arToolSheet').addEventListener('wheel',event=>{
 const sheet=event.currentTarget;if(!sheet.classList.contains('set-preset-sheet')||sheet.hidden)return;
 event.stopPropagation();event.preventDefault();
 const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?sheet.clientHeight:1);
 sheet.scrollTop+=delta;
},{passive:false});
function renderSetPresets(body,title,mode){
 const current=studio,instance=currentPresetInstance(),set=instance&&cloudSets.find(s=>s.id===instance.setId),layouts=mode==='set-layouts';
 const generalLayout=layouts&&set?.catalog_scope==='general'&&set.company_id!==cloudMembership?.company_id;
 const manager=cloudMembership?.role==='company_admin'&&(set?.company_id===cloudMembership.company_id||generalLayout),kind=layouts?'چیدمان':'ترکیب رنگ';
 const editable=record=>!generalLayout||record?.scope_company_id===cloudMembership.company_id;
 title.textContent='';$('#arToolSheet').classList.add('set-preset-sheet');
 const header=$('#arPresetHeader');header.replaceChildren();header.hidden=false;
 header.innerHTML='<div class="set-tabs preset-tabs"><button type="button" data-preset-tab="set-layouts" class="'+(layouts?'selected':'')+'">چیدمان</button><button type="button" data-preset-tab="set-colors" class="'+(!layouts?'selected':'')+'">رنگ</button></div>';
 body.innerHTML='<div class="preset-content"></div>';
 header.querySelectorAll('[data-preset-tab]').forEach(btn=>btn.onclick=()=>{arSheetMode=btn.dataset.presetTab;renderSetPresets(body,title,arSheetMode);});
 const content=body.querySelector('.preset-content');
 if(!set){content.textContent='لطفاً از «کل ست» برای ایجاد مرجع استفاده کنید.';return;}
 const records=pendingPresets(set,layouts).map(r=>layouts?completeLayout(set,r):r),defaultId=(layouts?defaultLayout({...set,layouts:records}):defaultColorway({...set,colorways:records}))?.id;
 let selectedId=null,selectMode=false,busy=false;
 content.innerHTML=(manager?'<div class="preset-admin"><button type="button" data-preset-save>＋ ذخیره '+kind+'</button><label class="preset-select-toggle"><input type="checkbox" data-preset-select> انتخاب</label><button type="button" data-preset-default disabled>★ پیش‌فرض</button><button type="button" data-preset-delete disabled>حذف</button></div><div class="preset-save-form" hidden><select data-preset-target aria-label="محل ذخیره" style="font:inherit;max-width:100%;min-height:36px"><option value="">ذخیره به‌عنوان مورد جدید</option>'+records.filter(r=>!r.syncPending&&editable(r)).map(r=>'<option value="'+escSet(r.id)+'">جایگزینی '+escSet(r.name)+'</option>').join('')+'</select><input type="text" maxlength="70" data-preset-name aria-label="نام '+kind+'"><button type="button" data-preset-confirm>ثبت</button><button type="button" data-preset-cancel>لغو</button></div>':'')+'<div class="set-preset-strip '+(layouts?'layout-presets':'color-presets')+'">'+records.map((record,i)=>'<button type="button" title="'+escSet(record.name)+'" aria-label="'+escSet(record.name)+(record.id===defaultId?'، پیش‌فرض':'')+'" data-set-preset="'+i+'">'+(layouts?planThumbnail(record):setColorPreview(record))+'<strong class="preset-caption">'+escSet(record.name)+'</strong>'+(record.id===defaultId?'<i class="preset-default-star" aria-hidden="true">★</i>':'')+(record.syncPending?'<i class="preset-sync-badge" title="'+escSet(record.syncError||'در انتظار ثبت سرور')+'" aria-label="ثبت سرور تأیید نشده">!</i>':'')+'</button>').join('')+'</div>'+(records.length?'':'<p class="set-empty">هنوز مورد رسمی ذخیره نشده است.</p>');
 for(const img of content.querySelectorAll('.set-color-chips img')){
  img.onerror=()=>img.remove();if(img.complete&&!img.naturalWidth)img.remove();
 }
 const tiles=[...content.querySelectorAll('[data-set-preset]')];
 const status=document.createElement('small');status.setAttribute('role','status');status.style.cssText='display:block;white-space:normal;overflow-wrap:anywhere;padding:3px 8px';
 content.prepend(status);
 const admin=content.querySelector('.preset-admin');if(admin)header.append(admin);
 const report=message=>{status.textContent=message;toast(message);};
 const failed=records.find(r=>r.syncError);
 if(failed)status.textContent='فقط روی دستگاه ذخیره شده است. '+failed.syncError;
 else if(records.some(r=>r.syncPending))status.textContent='روی دستگاه ذخیره شد. در انتظار ثبت سرور…';
 const control=name=>header.querySelector('[data-preset-'+name+']')||content.querySelector('[data-preset-'+name+']');
 function sync(){for(const btn of tiles){btn.classList.toggle('selected',records[Number(btn.dataset.setPreset)]?.id===selectedId);btn.disabled=busy;}if(manager){control('default').disabled=busy||!selectedId||records.some(r=>r.id===selectedId&&(r.syncPending||!editable(r)))||navigator.onLine===false;control('delete').disabled=busy||!selectedId||records.some(r=>r.id===selectedId&&!editable(r))||(navigator.onLine===false&&!records.some(r=>r.id===selectedId&&r.syncPending));control('save').disabled=busy;control('select').disabled=busy;control('confirm').disabled=busy;}}
 tiles.forEach(btn=>btn.onclick=async()=>{const record=records[Number(btn.dataset.setPreset)];if(busy)return;if(selectMode){selectedId=record.id;sync();return;}if(record.recovered)report('چیدمان قدیمی ناقص بود و با قطعات همین ست تکمیل شد.');if(record.syncPending&&record.syncError&&navigator.onLine!==false)void flushPresetQueue();busy=true;sync();try{if(layouts){if(!applySetLayout(current,instance,record,publishedCatalogIndexes()))throw Error('قطعه مشترک با این چیدمان وجود ندارد.');}else if(!await applySetColor(current,instance,record))throw Error('رنگ‌بندی با قطعات این ست تطابق ندارد.');selectedId=record.id;status.textContent=record.syncPending?'فقط روی دستگاه ذخیره شده است.':'';}catch(error){report(error.message||'اعمال تنظیمات انجام نشد.');}finally{busy=false;sync();}});
 if(!manager)return;
 control('select').onchange=()=>{selectMode=control('select').checked;selectedId=null;control('save').disabled=false;sync();};
 control('target').onchange=()=>{
  const prior=records.find(r=>r.id===control('target').value);
  control('name').value=prior?.name||kind+' '+(records.length+1);
  control('confirm').textContent=prior?'جایگزینی':'ثبت';
 };
 control('save').onclick=()=>{const prior=selectedId?records.find(r=>r.id===selectedId&&!r.syncPending&&editable(r)):null;control('target').value=prior?selectedId:'';control('confirm').textContent=prior?'جایگزینی':'ثبت';const form=content.querySelector('.preset-save-form');form.hidden=false;control('name').value=prior?prior.name:kind+' '+(records.length+1);control('name').focus();};
 control('cancel').onclick=()=>{content.querySelector('.preset-save-form').hidden=true;};
 const refreshPanel=()=>{if(studio===current&&arSheetMode===mode&&!$('#arToolSheet').hidden&&content.isConnected)renderSetPresets(body,title,mode);};
 async function run(action){if(busy)return;if(navigator.onLine===false){toast('مدیریت چیدمان‌ها به اینترنت نیاز دارد.');return;}busy=true;sync();try{await action();refreshPanel();}catch(error){report(error.message||'عملیات انجام نشد.');}finally{busy=false;if(content.isConnected)sync();}}
 function freshSet(){const result=cloudSets.find(x=>x.id===set.id);if(!result)throw Error('این ست دیگر در دسترس نیست.');return result;}
 control('confirm').onclick=()=>{
  if(busy)return;
  try{
   const name=control('name').value.trim();if(!name)throw Error('نام را وارد کنید.');
   if(studio!==current||current.setMotion)throw Error('ابتدا جابه‌جایی ست را تمام کنید.');
   const latest=freshSet(),live={...instance,members:members(current,instance.id)};
   if(!layouts&&live.members.some(m=>m.userData.pendingMaterialChanges||m.userData.loadError||(m.userData.imported&&!m.userData.modelLoaded)))throw Error('ابتدا بارگذاری مدل‌ها و متریال‌ها را کامل کنید.');
   if(current.setControllers?.get(live.id)?.userData.setId!==latest.id)throw Error('مرجع ست در صحنه نیست.');
   if(!layouts&&!live.members.length)throw Error('برای ذخیرهٔ رنگ، قطعه‌ای برای رنگ‌آمیزی وجود ندارد.');
   const all=pendingPresets(latest,layouts);
   const target=control('target').value,prior=all.find(r=>r.id===target);
   if(target&&(!prior||prior.syncPending||!editable(prior)))throw Error('ذخیرهٔ انتخاب‌شده در دسترس نیست.');
   if(target&&!confirm('«'+prior.name+'» با تغییرات فعلی جایگزین شود؟'))return;
   const wasDefault=target&&target===defaultId;
   if(layouts){
    const state=setLayoutState(current,live,{makeDefault:!(generalLayout?all.filter(editable):all).length||!!wasDefault});

    if(state.defaultSetLayout)state.defaultSelectedAt=Date.now();
    enqueuePreset('layout',set.id,{layoutId:target||null,setId:set.id,name,room:space,templateKind:'empty',capacity:state.items.length,sceneState:state},{name,room:space,template_kind:'empty',capacity:state.items.length,scene_state:state,...(generalLayout?{scope_company_id:cloudMembership.company_id}:{})});
    // Saving is a snapshot; it must not alter the membership or pose of live objects.
   }else{
    const state=setColorState(current,live);if(all.some(r=>r.id!==target&&equivalentColorway(state,r.material_map)))throw Error('این ترکیب رنگ قبلاً ذخیره شده است.');
    state.presetUpdatedAt=Date.now();if(!all.length||wasDefault){state.defaultSetColorway=true;state.defaultSelectedAt=Date.now();}
    enqueuePreset('color',set.id,{colorwayId:target||null,setId:set.id,name,materialMap:state},{name,material_map:state});
   }
   content.querySelector('.preset-save-form').hidden=true;
   refreshPanel();toast(navigator.onLine===false?'ذخیره شد؛ در انتظار اتصال به سرور.':'ذخیره شد؛ در حال ثبت سرور.');
   void flushPresetQueue();
  }catch(error){report(error.message||'ذخیره انجام نشد.');}
 };
 control('default').onclick=()=>{const id=selectedId;if(!id)return;void run(async()=>{const latest=freshSet(),record=(layouts?latest.layouts:latest.colorways).find(r=>r.id===id);if(!record)throw Error('گزینه انتخاب‌شده دیگر موجود نیست.');const all=layouts?latest.layouts:latest.colorways;const field=layouts?'scene_state':'material_map';const selectedAt=Math.max(Date.now(),...all.map(r=>Number(r[field]?.defaultSelectedAt||r[field]?.presetUpdatedAt)||0))+1;
  const chosen=layouts?completeLayout(latest,record):record;
  if(layouts){
   if(!applySetLayout(current,instance,chosen,publishedCatalogIndexes()))throw Error('چیدمان کامل نشد.');
  }else if(!await withNetworkDeadline(applySetColor(current,instance,chosen),15000))throw Error('رنگ‌بندی سازگار نیست.');
  const saved=await withNetworkDeadline(layouts?saveOfficialLayout({setId:set.id,layoutId:id,name:record.name,room:record.room,templateKind:record.template_kind,capacity:record.capacity,sceneState:{...chosen.scene_state,defaultSetLayout:true,defaultSelectedAt:selectedAt}})
  :saveOfficialColorway({setId:set.id,colorwayId:id,name:record.name,materialMap:{...record.material_map,defaultSetColorway:true,defaultSelectedAt:selectedAt}}),15000);
  const targetSet=freshSet(),collection=layouts?'layouts':'colorways';
  targetSet[collection]=targetSet[collection].map(x=>x.id===id?saved:x);
  presetRevision++;
  void cachePresets(ownerKey(cloudMembership),[targetSet]).catch(()=>toast('به‌روزرسانی نسخه آفلاین انجام نشد.'));
  toast(kind+' پیش‌فرض تعیین شد.');
 });};
 control('delete').onclick=()=>{const id=selectedId;if(!id)return;if(!confirm(kind+' انتخاب‌شده حذف شود؟'))return;const key=presetQueueKey(),queued=key?readPresetQueue(key).some(q=>q.id===id):false;const setNow=cloudSets.find(x=>x.id===set.id),hasServer=!!(setNow&&(layouts?setNow.layouts:setNow.colorways).some(r=>r.id===id));if(!hasServer&&queued){try{writePresetQueue(key,readPresetQueue(key).filter(q=>q.id!==id));selectedId=null;presetRevision++;refreshPanel();toast(kind+' حذف شد.');}catch(error){report(error.message||'حذف انجام نشد.');}return;}void run(async()=>{const latest=freshSet(),record=(layouts?latest.layouts:latest.colorways).find(r=>r.id===id);if(!record)throw Error('گزینه انتخاب‌شده دیگر موجود نیست.');await withNetworkDeadline(layouts?archiveOfficialLayout(id):archiveOfficialColorway(id),15000);if(key)try{writePresetQueue(key,readPresetQueue(key).filter(q=>q.id!==id));}catch{}const group=freshSet(),col=layouts?'layouts':'colorways';group[col]=group[col].filter(r=>r.id!==id);selectedId=null;presetRevision++;void cachePresets(ownerKey(cloudMembership),[group]).catch(()=>{});toast(kind+' حذف شد.');});};
 sync();
}
function showSetSave(){if(cloudMembership?.role!=='company_admin')return;const selected=currentPresetInstance(),source=selected&&cloudSets.find(s=>s.id===selected.setId);if(source&&source.company_id!==cloudMembership.company_id&&source.catalog_scope!=='general'){toast('دسترسی به این ست مجاز نیست.');return;}if(!studio?.setControllers?.size){toast('لطفاً ست را یکجا وارد صحنه کنید.');return;}if(arSheetMode==='set-layouts')closeArSheet();showArSheet('set-layouts');}
$('#cadAddCatalog').onclick=()=>showArSheet('add');
$('#setInstanceLayouts').onclick=()=>showArSheet('set-layouts');
$('#setInstanceColors').onclick=()=>showArSheet('set-colors');
$('#setInstanceSave').onclick=showSetSave;

function showArSheet(mode){
 if(!studio||(!studio.placed&&!minimap.expanded))return;
 if(navigator.onLine===false&&['save','request-layout'].includes(mode)){toast('انتشار رسمی و ارسال درخواست به اینترنت نیاز دارد؛ چیدمان فعلی روی دستگاه محفوظ است.');return;}
 if(arSheetMode===mode){closeArSheet();return;}
 if(mode==='objects')studio.cancelGesture();
 closeArSheet();closeCalibrationKeypad();$('#arArchitectureActions').hidden=true;arSheetMode=mode;
 const body=$('#arSheetContent'),title=$('#arSheetTitle');body.innerHTML='';
 const selected=studio.selected;
 if(mode==='add'||mode==='accessories'){renderSetCatalog(body,title,mode);$('#arToolSheet').hidden=false;if(navigator.onLine!==false){void refreshCatalogIfNeeded();if(refreshingCatalog)repaintOpenCatalog();}return;}
 if(mode==='set-layouts'||mode==='set-colors'){renderSetPresets(body,title,mode);$('#arToolSheet').hidden=false;return;}
 if(mode==='arrangements'){
  title.textContent='چیدمان‌ها و رنگ‌بندی‌ها';
  const areas=[['پذیرایی','پذیرایی'],['ناهارخوری','ناهارخوری'],['خواب','اتاق خواب'],['اداری','اداری']];
  body.innerHTML='<p class="sheet-tip">دسته چیدمان:</p><div class="ar-category-tabs">'+areas.map(([id,label])=>'<button type="button" data-layout-area="'+id+'" class="'+(space===id?'selected':'')+'">'+label+'</button>').join('')+'</div><div class="ar-category-tabs"><button type="button" data-layout-choice="layouts">تنوع چیدمان</button><button type="button" data-layout-choice="colors">رنگ‌بندی‌های آماده</button></div>';
  body.querySelectorAll('[data-layout-area]').forEach(btn=>btn.onclick=()=>{
   space=btn.dataset.layoutArea;
   body.querySelectorAll('[data-layout-area]').forEach(b=>b.classList.toggle('selected',b===btn));
  });
  body.querySelector('[data-layout-choice="layouts"]').onclick=()=>{closeArSheet();showArSheet(activeCloudSetId?'cloud-layouts':'saved');};
  body.querySelector('[data-layout-choice="colors"]').onclick=()=>{closeArSheet();showArSheet('colorways');};
 }else if(mode==='add'||mode==='replace'||mode==='accessories'){
  void refreshCatalogIfNeeded();
  const replacing=mode==='replace';
  title.textContent=replacing?'تعویض مدل با حفظ جایگاه':mode==='accessories'?'اکسسوری‌ها و فرش':'افزودن آیتم مبلمان';
  if(!replacing)studio.setPlacementEnabled(true);
  const activeSet=getActiveCloudSet(),allowedProducts=publishedCatalogIndexes();
  const categories=ASSET_CATEGORIES.map(c=>({...c,indexes:[...new Set([...c.indexes.filter(i=>!libraryHidden(i)&&(!getCloudProductInfo(i)?.metadata.category||getCloudProductInfo(i).metadata.category===c.id)),...cloudProductInfoList().filter(p=>(p.catalog_index<32||getCloudProduct(p.catalog_index))&&p.metadata.category===c.id).map(p=>p.catalog_index)])]}));
  const furnitureIds=new Set(['seating','low-tables','dining','workspace','bedroom']);
  const groups=replacing&&selected?
   categories.map(c=>({...c,indexes:variantsFor(selected.userData.index).filter(i=>c.indexes.includes(i)&&(!allowedProducts||allowedProducts.has(i)))})).filter(c=>c.indexes.length):
   mode==='accessories'
    ?[{id:'accessories',label:'همه اکسسوری‌ها',indexes:[...new Set(categories.filter(c=>!furnitureIds.has(c.id)).flatMap(c=>c.indexes))].filter(i=>i!==5&&(!allowedProducts||allowedProducts.has(i)))}]
    :categories.filter(c=>furnitureIds.has(c.id)).map(c=>({...c,indexes:c.indexes.filter(i=>i!==5&&(!allowedProducts||allowedProducts.has(i)))})).filter(c=>c.indexes.length);
  body.innerHTML=`<div class="ar-category-tabs">${groups.map((c,i)=>`<button data-category="${c.id}" class="${i===0?'selected':''}">${c.label}</button>`).join('')}</div>
   <div class="ar-object-grid" id="categoryObjects"></div>
   <small class="sheet-tip">${replacing?'جایگاه و رنگ مدل تا حد ممکن حفظ می‌شود.':'نشانگر + روی کف، محل مدل جدید را نشان می‌دهد؛ قبل از انتخاب مدل دوربین را به جای دلخواه بگیر.'}</small>
   ${groups.some(c=>c.id==='wall-art')?'<small class="sheet-tip">تابلوها فعلاً روی یک صفحه عمودی مجازی در موقعیت تقریبی قرار می‌گیرند؛ تشخیص خودکار دیوار واقعی نیاز به WebXR Plane Detection دارد.</small>':''}`;
  function populate(category){
   const group=groups.find(c=>c.id===category)||groups[0];if(!group)return;
   const holder=body.querySelector('#categoryObjects');holder.innerHTML=group.indexes.map(i=>{const cloud=getCloudProduct(i)||getCloudProductInfo(i),name=(i===1000?SHEEN_CHAIR_SAMPLE.name:cloud?.name||libraryModel(i)?.name||catalogImages[i]?.[0]||'مدل').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));return `<button data-add-object="${i}" class="catalog-tile"><span class="catalog-preview">${cloud&&i>=32&&!cloud.thumbnail_url&&!libraryThumbnail(i)?'<span class="catalog-no-preview">◈<small>مدل سه‌بعدی</small></span>':catalogThumbnailMarkup(cloud?.thumbnail_url||libraryThumbnail(i)||`assets/chido/thumbs/${i}.jpg?v=${i===1000?'0.16.10':'0.7.0'}`,'پیش‌نمایش '+name,'width="192" height="192"')}</span><span class="catalog-name">${name}</span></button>`;}).join('');
   body.querySelectorAll('[data-category]').forEach(btn=>btn.classList.toggle('selected',btn.dataset.category===group.id));
   holder.querySelectorAll('[data-add-object]').forEach(btn=>btn.onclick=()=>{
    if(studio.items.length>=24&&!replacing){toast('به محدودیت ۲۴ آبجکت رسیدی.');return;}
    const i=Number(btn.dataset.addObject);if(!publishedCatalogIndexes().has(i))return;const mesh=replacing?studio.replaceSelected(i):studio.addAtMarker(i);
    if(!mesh){toast('فضای کافی برای این مدل نیست؛ ابتدا آبجکت‌ها را جابه‌جا کن.');return;}
    closeArSheet();toast('«'+(mesh.userData.product?.name||catalogImages[i]?.[0]||'مدل')+'» انتخاب شد.');
   });
  }
  body.querySelectorAll('[data-category]').forEach(btn=>btn.onclick=()=>populate(btn.dataset.category));
  populate(groups[0]?.id);
 }else if(mode==='colors'){
  const surface=studio.architecture?.selectedSurface();
  if(surface&&['floor','wall'].includes(surface.kind)){
   const options=surface.kind==='floor'?FLOOR_FINISHES:WALL_FINISHES;
   const current=surface.kind==='floor'?studio.architecture.data.floorMaterial:studio.architecture.data.walls.find(w=>w.id===surface.id)?.material||studio.architecture.data.wallMaterial;
   title.textContent=surface.kind==='floor'?'تکسچر و رنگ کف':'تکسچر و رنگ دیوار';
   body.innerHTML=`<div class="architecture-finish-grid">${options.map(f=>`<button data-architecture-finish="${f.id}" class="${current===f.id?'selected':''}"><img src="${finishPreviewDataUrl(f.id)}" alt="بافت ${f.label}"><span>${f.label}</span></button>`).join('')}</div><small class="sheet-tip">سرامیک ۱×۱ متر؛ موکت بافت‌دار؛ بازتاب محیطی کف سرامیکی فعال است.</small>`;
   body.querySelectorAll('[data-architecture-finish]').forEach(btn=>btn.onclick=()=>{
    if(studio.architecture.setSelectedFinish(btn.dataset.architectureFinish)){
     body.querySelectorAll('[data-architecture-finish]').forEach(b=>b.classList.toggle('selected',b===btn));
    }
   });
  }else if(selected?.userData.index===31){
    title.textContent='متریال فرش';body.innerHTML='<p class="sheet-tip">فرش واردشده تکسچر اختصاصی دارد و رنگ آن از فایل GLB خوانده می‌شود.</p>';
   }else if(selected?.userData.index===7){
   title.textContent='طرح و رنگ فرش';
   body.innerHTML=`<div class="rug-grid">${RUG_STYLES.map(r=>`<button data-rug="${r.id}" class="${selected.userData.rugStyle===r.id?'selected':''}"><img src="${rugPreviewDataUrl(r.id)}" alt="${r.name}"><span>${r.name}</span></button>`).join('')}</div>`;
   body.querySelectorAll('[data-rug]').forEach(btn=>btn.onclick=()=>{studio.setRugStyle(btn.dataset.rug);body.querySelectorAll('[data-rug]').forEach(b=>b.classList.toggle('selected',b===btn));});
  }else if(selected?.userData.imported){
   title.textContent='متریال · '+selected.userData.product.name;
   mountMaterialPanel(body,studio,selected,{notify:toast,membership:cloudMembership,beforeChange:target=>{if(studio===target)minimap.checkpoint({outsidePlan:true});}});
  }else{
   title.textContent=selected?'رنگ و جنس · '+selected.userData.product.name:'ابتدا آبجکت را انتخاب کن';
   const colors=[...themes[themeIndex].colors,'#b6bca2','#70858b','#b79c85','#ae8574','#546356','#5f5753','#efe8df'];
   body.innerHTML=`<div class="ar-color-grid">${colors.map((c,i)=>`<button data-material="${c}" title="${c}" aria-label="رنگ ${i+1}" style="--swatch:${c}"><span></span></button>`).join('')}</div>`;
   body.querySelectorAll('[data-material]').forEach(btn=>btn.onclick=()=>{if(!studio.selected)return;studio.color(btn.dataset.material);});
  }
 }else if(mode==='objects'){
  title.textContent='اشیای صحنه';
  $('#arToolSheet').classList.add('set-catalog-sheet','scene-catalog');
  const tiles=studio.items.map(m=>{
   const {id,index,product}=m.userData;
   const p=getCloudProduct(index)||getCloudProductInfo(index),thumb=p?.thumbnail_url||libraryThumbnail(index)||((index<32||index===1000)?'assets/chido/thumbs/'+index+'.jpg':'');
   const name=escSet(product.name),selected=studio.lockedItem===m;
   return '<button type="button" class="set-product-tile'+(selected?' selected':'')+'" title="'+name+'" aria-label="'+name+'" aria-pressed="'+selected+'" data-select-id="'+id+'">'+
    (thumb?catalogThumbnailMarkup(thumb):'<span class="set-model-icon">◈</span>')+'</button>';
  });
  const rows=[];for(let i=0;i<tiles.length;i+=5)rows.push('<div class="set-catalog-row"><div class="set-product-strip">'+tiles.slice(i,i+5).join('')+'</div></div>');
  body.innerHTML='<div class="set-catalog-rows">'+(rows.join('')||'<p class="set-empty">هنوز وسیله‌ای در صحنه نیست.</p>')+'</div>';
  body.querySelectorAll('[data-select-id]').forEach(btn=>btn.onclick=()=>{
   const item=studio.items.find(m=>m.userData.id===Number(btn.dataset.selectId));if(!item)return;
   closeArSheet();closeRoomCenterMode();
   if(studio.measureTool.active)$('#arRulerTool').click();
   if(studio.moveLayoutMode)studio.setMoveLayoutMode(false);
   if(studio.architecture?.mode)studio.architecture.cancelPlacement();
   $('#arArchitectureActions').hidden=true;studio.setRoomCalibrationGuides(false);
   if(!item.visible)studio.setItemVisible(item.userData.id,true);
   studio.lockItem(item);syncObjectLock();
  });
 }else if(mode==='features'){
  if(!selected){title.textContent='ابتدا یک مدل انتخاب کن';return;}
  const i=selected.userData.index;
  title.textContent='تغییر مدل و ویژگی‌های '+selected.userData.product.name;
  if(isSofa(i)){
   body.innerHTML=`<p class="feature-caption">تعداد نشیمن</p><div class="feature-options">${[1,2,3].map(n=>`<button data-sofa-seats="${n}" class="${selected.userData.seats===n?'selected':''}">${fa(n)} نفره</button>`).join('')}</div>
   <p class="feature-caption">کوسن روی مبل</p><div class="feature-options">${CUSHION_PRESETS.map(p=>`<button data-cushion="${p.id}" class="${selected.userData.cushionPreset===p.id?'selected':''}">${p.name}</button>`).join('')}</div>`;
   body.querySelectorAll('[data-sofa-seats]').forEach(btn=>btn.onclick=()=>{if(!studio.setSofaSeats(+btn.dataset.sofaSeats)){toast('برای این ابعاد فضای کافی وجود ندارد.');return;}closeArSheet();showArSheet('features');});
   body.querySelectorAll('[data-cushion]').forEach(btn=>btn.onclick=()=>{studio.setSofaCushions(btn.dataset.cushion);closeArSheet();showArSheet('features');});
  }else if(i===10){
   body.innerHTML=`<p class="feature-caption">تعداد نفرات و صندلی‌های همراه</p><div class="feature-options">${[2,4,6,8].map(n=>`<button data-seats="${n}" class="${selected.userData.capacity===n?'selected':''}">${fa(n)} نفره</button>`).join('')}</div>`;
   body.querySelectorAll('[data-seats]').forEach(btn=>btn.onclick=()=>{if(!studio.setDiningCapacity(+btn.dataset.seats)){toast('برای این ابعاد فضای کافی وجود ندارد.');return;}closeArSheet();showArSheet('features');});
  }else if(isLamp(i)){
   body.innerHTML=`<p class="feature-caption">نوع آباژور</p><div class="feature-options">${[6,14,15,28,29].map(id=>`<button data-lamp="${id}" class="${i===id?'selected':''}">${catalogImages[id][0]}</button>`).join('')}</div>`;
   body.querySelectorAll('[data-lamp]').forEach(btn=>btn.onclick=()=>{if(!studio.replaceSelected(+btn.dataset.lamp)){toast('فضای کافی برای این مدل وجود ندارد.');return;}closeArSheet();showArSheet('features');});
  }else if(i===31){
    body.innerHTML='<p class="sheet-tip">این فرش با ابعاد اصلی ۳۰۰ × ۲۰۰ سانتی‌متر و تکسچر GLB نمایش داده می‌شود. سایه و کالیژن ندارد.</p>';
   }else if(i===7){
    title.textContent='تنظیمات فرش · ابعاد و طرح';
    const size=selected.userData.product.size;
    body.innerHTML=`<p class="feature-caption">ابعاد فرش (متر)</p><div class="feature-options rug-sizes">${RUG_SIZE_PRESETS.map(p=>`<button data-rug-size="${p.id}" class="${Math.abs(size[0]-p.size[0])<.01&&Math.abs(size[2]-p.size[2])<.01?'selected':''}">${p.label}</button>`).join('')}</div><p class="feature-caption">طرح و رنگ فرش</p><div class="rug-grid">${RUG_STYLES.map(r=>`<button data-rug="${r.id}" class="${selected.userData.rugStyle===r.id?'selected':''}"><img src="${rugPreviewDataUrl(r.id)}" alt="${r.name}"><span>${r.name}</span></button>`).join('')}</div><small class="sheet-tip">ابعاد واقعی و طرح فرش همراه چیدمان ذخیره می‌شوند.</small>`;
    body.querySelectorAll('[data-rug-size]').forEach(btn=>btn.onclick=()=>{const preset=RUG_SIZE_PRESETS.find(p=>p.id===btn.dataset.rugSize);if(preset&&studio.setRugSize(preset.size)){closeArSheet();showArSheet('features');}else toast('برای این اندازه فرش فضای کافی نیست.');});
    body.querySelectorAll('[data-rug]').forEach(btn=>btn.onclick=()=>{if(studio.setRugStyle(btn.dataset.rug))body.querySelectorAll('[data-rug]').forEach(b=>b.classList.toggle('selected',b===btn));});
   }
   else if(isTable(i)||isWallArt(i)){
   const variants=variantsFor(i);body.innerHTML=`<p class="feature-caption">اندازه و شکل مدل</p><div class="feature-options">${variants.map(id=>`<button data-variant="${id}" class="${i===id?'selected':''}">${catalogImages[id]?.[0]||'مدل'}</button>`).join('')}</div>${isWallArt(i)?'<label class="wall-art-upload">تصویر تابلو <input type="file" id="artImageFile" accept="image/jpeg,image/png,image/webp"></label><small class="sheet-tip">تصویر شخصی در همین دستگاه و همراه چیدمان ذخیره می‌شود.</small>':''}`;
   body.querySelectorAll('[data-variant]').forEach(btn=>btn.onclick=()=>{if(!studio.replaceSelected(+btn.dataset.variant)){toast('فضای کافی برای این مدل وجود ندارد.');return;}closeArSheet();showArSheet('features');});
    if(isWallArt(i))$('#artImageFile').onchange=async event=>{try{const file=event.target.files?.[0];if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024)throw Error('فایل تصویر معتبر نیست یا بیش از ۸ مگابایت است.');const picture=await createImageBitmap(file),ratio=selected.userData.product.size[0]/selected.userData.product.size[1],canvas=document.createElement('canvas');canvas.width=Math.min(640,Math.round(480*ratio));canvas.height=Math.round(canvas.width/ratio);const context=canvas.getContext('2d');if(!context)throw Error('دسترسی به Canvas ممکن نیست.');const scale=Math.max(canvas.width/picture.width,canvas.height/picture.height),w=picture.width*scale,h=picture.height*scale;context.drawImage(picture,(canvas.width-w)/2,(canvas.height-h)/2,w,h);picture.close?.();if(!studio.setWallArtImage(canvas.toDataURL('image/jpeg',.72),selected))throw Error('تصویر ذخیره نشد.');toast('تصویر تابلو عوض شد.');}catch(error){toast(error.message||'تغییر تصویر ممکن نشد.');}};
  }else body.innerHTML='<p class="sheet-tip">رنگ، چرخش، جابه‌جایی و تعویض مدل در دسترس است.</p>';
 }else if(mode==='request-layout'){
  const set=getActiveCloudSet();title.textContent='درخواست چیدمان جدید';
  body.innerHTML='<p class="sheet-tip">توضیح بده چه ترکیب یا حالت جدیدی برای این ست لازم داری. مدیر شرکت درخواست را بررسی می‌کند.</p><textarea id="cloudLayoutRequestText" rows="4" maxlength="800" placeholder="مثلاً یک چیدمان L شکل با فضای بیشتر برای میز جلو مبلی…"></textarea><button id="sendCloudLayoutRequest" class="primary">ارسال درخواست</button>';
  $('#sendCloudLayoutRequest').onclick=async()=>{
   const description=$('#cloudLayoutRequestText').value.trim();if(description.length<5){toast('توضیح درخواست کوتاه است.');return;}
   try{await requestOfficialLayout({setId:set.id,description});closeArSheet();toast('درخواست برای مدیر شرکت ارسال شد.');}
   catch(error){toast(error.message||'ارسال درخواست انجام نشد.');}
  };
 }else if(mode==='cloud-layouts'){
  const set=getActiveCloudSet();title.textContent='چیدمان‌های رسمی';
  body.innerHTML=set?'<div class="cloud-sheet-list">'+set.layouts.map(item=>`<div class="cloud-sheet-row-wrap"><button class="cloud-sheet-row" data-open-cloud-layout="${item.id}"><strong>${item.name}</strong><small>${item.room} · ${item.capacity} نفر</small></button>${cloudMembership?.role==='company_admin'?'<button class="cloud-archive" data-archive-cloud-layout="'+item.id+'">آرشیو</button>':''}</div>`).join('')+'</div>':'<p class="sheet-tip">ست فعالی انتخاب نشده است.</p>';
  body.querySelectorAll('[data-open-cloud-layout]').forEach(btn=>btn.onclick=()=>{
   const record=set.layouts.find(item=>item.id===btn.dataset.openCloudLayout);if(!record)return;
   activeCloudLayout=record;space=record.room||space;peopleCount=Number(record.capacity)||5;layout=record.template_kind||'empty';
   if(record.scene_state){const next=filterPublishedScene(record.scene_state,publishedCatalogIndexes());if(!next||next.items.length!==record.scene_state.items.length){toast('اطلاعات بعضی مدل‌ها در دسترس نیست؛ چیدمان تغییر نکرد.');return;}studio.clear();sceneMemory=next;studio.restoreState(next);}
   else{studio.clear();studio.seed('empty',space,peopleCount);}
   minimap.requestRender();closeArSheet();toast('چیدمان رسمی باز شد.');
  });
  body.querySelectorAll('[data-archive-cloud-layout]').forEach(btn=>btn.onclick=async()=>{
   if(!confirm('این چیدمان از فهرست رسمی خارج شود؟'))return;
   try{await archiveOfficialLayout(btn.dataset.archiveCloudLayout);await refreshCloudSets({force:true});showArSheet('cloud-layouts');toast('چیدمان آرشیو شد.');}
   catch(error){toast(error.message||'آرشیو چیدمان انجام نشد.');}
  });
 }else if(mode==='colorways'){
  const set=getActiveCloudSet();title.textContent='رنگ‌بندی‌های رسمی ست';
  body.innerHTML=set?'<div class="cloud-sheet-list">'+set.colorways.map(item=>`<div class="cloud-sheet-row-wrap"><button class="cloud-sheet-row" data-apply-cloud-colorway="${item.id}"><strong>${item.name}</strong><small>اعمال روی محصولات این ست</small></button>${cloudMembership?.role==='company_admin'?'<button class="cloud-archive" data-archive-cloud-colorway="'+item.id+'">آرشیو</button>':''}</div>`).join('')+'</div>':'<p class="sheet-tip">ست فعالی انتخاب نشده است.</p>';
  body.querySelectorAll('[data-apply-cloud-colorway]').forEach(btn=>btn.onclick=()=>{const record=set.colorways.find(item=>item.id===btn.dataset.applyCloudColorway);if(record){applyCloudColorway(record);closeArSheet();}});
  body.querySelectorAll('[data-archive-cloud-colorway]').forEach(btn=>btn.onclick=async()=>{
   if(!confirm('این رنگ‌بندی از فهرست رسمی خارج شود؟'))return;
   try{await archiveOfficialColorway(btn.dataset.archiveCloudColorway);await refreshCloudSets({force:true});showArSheet('colorways');toast('رنگ‌بندی آرشیو شد.');}
   catch(error){toast(error.message||'آرشیو رنگ‌بندی انجام نشد.');}
  });
 }else if(mode==='save'&&cloudMembership?.role==='company_admin'&&activeCloudSetId){
  const set=getActiveCloudSet();title.textContent='ذخیره رسمی در '+(set?.name||'ست');
  body.innerHTML=`<section class="cloud-save-section"><h3>چیدمان</h3><label>نام چیدمان<input id="cloudLayoutName" maxlength="70" value="${(activeCloudLayout?.name||'').replaceAll('"','&quot;')}" placeholder="مثلاً چیدمان هفت‌نفره"></label><button id="saveCloudLayoutNew" class="primary">ذخیره به‌عنوان چیدمان جدید</button>${activeCloudLayout?'<button id="saveCloudLayoutUpdate">به‌روزرسانی همین چیدمان رسمی</button>':''}</section><section class="cloud-save-section"><h3>رنگ‌بندی</h3><label>نام رنگ‌بندی<input id="cloudColorwayName" maxlength="70" value="${(activeCloudColorway?.name||'').replaceAll('"','&quot;')}" placeholder="مثلاً آبی نفتی"></label><button id="saveCloudColorway" class="primary">ذخیره رنگ‌بندی فعلی</button></section><small class="sheet-tip">ذخیره فقط با فشردن دکمه انجام می‌شود. جابه‌جایی و تغییر رنگ به‌تنهایی هیچ نسخه رسمی جدیدی نمی‌سازد.</small>`;
  const saveLayout=async overwrite=>{
   const name=$('#cloudLayoutName').value.trim();if(!name){toast('نام چیدمان را وارد کن.');return;}
   try{const saved=await saveOfficialLayout({setId:activeCloudSetId,layoutId:overwrite?activeCloudLayout?.id:null,name,room:space,templateKind:layout,capacity:peopleCount,sceneState:studio.exportState()});activeCloudLayout=saved;await refreshCloudSets({force:true});closeArSheet();toast('چیدمان رسمی ذخیره شد.');}
   catch(error){toast(error.message||'ذخیره چیدمان انجام نشد.');}
  };
  $('#saveCloudLayoutNew').onclick=()=>saveLayout(false);
  if($('#saveCloudLayoutUpdate'))$('#saveCloudLayoutUpdate').onclick=()=>saveLayout(true);
  $('#saveCloudColorway').onclick=async()=>{
   const name=$('#cloudColorwayName').value.trim();if(!name){toast('نام رنگ‌بندی را وارد کن.');return;}
   try{const saved=await saveOfficialColorway({setId:activeCloudSetId,colorwayId:activeCloudColorway?.id||null,name,materialMap:currentMaterialMap()});activeCloudColorway=saved;await refreshCloudSets({force:true});closeArSheet();toast('رنگ‌بندی رسمی ذخیره شد.');}
   catch(error){toast(error.message||'ذخیره رنگ‌بندی انجام نشد.');}
  };
 }else if(mode==='save'||mode==='saved'){
   title.textContent=mode==='save'?'ذخیره چیدمان':'چیدمان‌های ذخیره‌شده';
   const saved=listCustomLayouts().filter(x=>x.room===space);
   const name=activeSavedLayoutId?saved.find(x=>x.id===activeSavedLayoutId)?.name:'';
   body.innerHTML=(mode==='save'?'<p class="sheet-tip">چیدمان در حافظه همین مرورگر ذخیره می‌شود. برای برگشت، بدون خروج از AR چیدمان را از فهرست باز کن.</p><div class="custom-save-row"><input id="saveArrangementName" maxlength="70" placeholder="نام چیدمان" value="'+(name||'').replaceAll('"','&quot;')+'"><button id="saveArrangementConfirm">ذخیره به‌عنوان جدید</button></div>'+(activeSavedLayoutId?'<button id="overwriteArrangement">به‌روزرسانی چیدمان فعلی</button>':''):'')+
    '<div class="ar-save-list">'+(saved.map(x=>'<div class="ar-save-list-row"><strong>'+x.name.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</strong><button data-open-ar-layout="'+x.id+'">بازکردن</button><button data-remove-ar-layout="'+x.id+'" aria-label="حذف">×</button></div>').join('')||'<small class="sheet-tip">چیدمان ذخیره‌شده‌ای برای این فضا وجود ندارد.</small>')+'</div>';
   const doSave=(overwrite=false)=>{try{const label=$('#saveArrangementName')?.value||name||'چیدمان '+space;
      const record={...currentSceneRecord(),name:label};
      const result=overwrite?overwriteCustomLayout(activeSavedLayoutId,record):saveCustomLayout(record);
      activeSavedLayoutId=result.id;toast('«'+result.name+'» ذخیره شد.');closeArSheet();
    }catch(error){console.warn(error);toast('ذخیره انجام نشد؛ فضای حافظه مرورگر را بررسی کن.');}};
   if($('#saveArrangementConfirm'))$('#saveArrangementConfirm').onclick=()=>doSave(false);
   if($('#overwriteArrangement'))$('#overwriteArrangement').onclick=()=>doSave(true);
   body.querySelectorAll('[data-open-ar-layout]').forEach(btn=>btn.onclick=()=>{
     const data=listCustomLayouts().find(x=>x.id===btn.dataset.openArLayout);
     if(!data)return;const next=filterPublishedScene(data.scene,publishedCatalogIndexes());if(!next||next.items.length!==data.scene.items.length){toast('اطلاعات بعضی مدل‌ها در دسترس نیست؛ چیدمان تغییر نکرد.');return;}loadSceneRecord(data);sceneMemory=next;studio.clear();studio.restoreState(next);minimap.requestRender();closeArSheet();toast('چیدمان در محیط AR باز شد.');
   });
   body.querySelectorAll('[data-remove-ar-layout]').forEach(btn=>btn.onclick=()=>{
     if(activeSavedLayoutId===btn.dataset.removeArLayout)activeSavedLayoutId=null;
     removeCustomLayout(btn.dataset.removeArLayout);closeArSheet();showArSheet(mode);
   });
  }else if(mode==='architecture'){
  title.textContent='ابزارهای فضا';
  const a=studio.architecture,chosen=a.selected();
  body.innerHTML=`<div class="feature-options architecture-tool-list">
   ${[['floor','کف چندضلعی'],['wall','دیوار پیوسته'],['window','پنجره ثابت · فقط فریم']].map(([key,label])=>`<button data-architecture-mode="${key}" class="${a.mode===key?'selected':''}">${label}</button>`).join('')}
  </div><small class="sheet-tip">کف: رأس‌ها را به ترتیب لمس کن و اتمام را بزن. دیوار: نقطه شروع و انتهای هر قطعه را لمس کن. پنجره فقط روی دیوار نصب می‌شود.</small>
  ${chosen?`<div class="window-editor"><strong>ابعاد پنجره انتخاب‌شده (متر)</strong>
    ${[['width','عرض'],['height','ارتفاع'],['sill','ارتفاع از کف'],['along','موقعیت روی دیوار']].map(([key,label])=>`<label>${label}<input data-window-edit="${key}" type="number" min="0" step=".01" value="${chosen[key].toFixed(2)}"></label>`).join('')}
    <button id="architectureDeleteWindow">حذف پنجره</button></div>`:''}`;
  body.querySelectorAll('[data-architecture-mode]').forEach(button=>button.onclick=()=>{
   const mode=a.setMode(button.dataset.architectureMode);closeArSheet();$('#arArchitectureActions').hidden=!mode;
   $('#arArchitectureConfirm').hidden=mode!=='wall';$('#arArchitectureCancel').hidden=mode!=='wall';$('#arArchitectureFinish').hidden=mode==='wall';
   $('#arArchitectureHint').textContent=mode==='floor'?'کف · رأس‌ها را ثبت کن':mode==='wall'?'دیوار · ابتدا A سپس B':mode==='window'?'پنجره · دیوار را لمس کن':'';
   if(mode)toast('ابزار «'+button.textContent+'» فعال شد.');
  });
  body.querySelectorAll('[data-window-edit]').forEach(input=>{
   useRoomPropertyKeypad(input,()=>{
    try{if(!a.editSelected({[input.dataset.windowEdit]:Number(input.value)}))throw Error('ابعاد یا موقعیت با دیوار سازگار نیست.');closeArSheet();showArSheet('architecture');}
    catch(error){toast(error.message);}
   });
  });
  if(chosen)body.querySelector('#architectureDeleteWindow').onclick=()=>{a.removeSelected();closeArSheet();};
 }else if(mode==='settings'){
  title.textContent='تنظیمات نور و ردیابی AR';
  const details=$('#arSettings');details.hidden=false;details.open=true;body.append(details);
  syncRoomLookControls();
  $('#arSettingsFPS').textContent=String(arReport?.fps??'—')+' FPS';
 }
 $('#arToolSheet').hidden=false;
}
$('#abLengthButton').onclick=()=>{$('#abCalibrationSheet').hidden=false;studio?.setRoomCalibrationGuides(true);$('#aractual').value=studio?.measurement().actualCm||Math.round(studio?.measurement().correctedCm||100);showCalibrationKeypad();};
$('#abCalibrationClose').onclick=closeCalibrationKeypad;
$('#arCalibrationTool').onclick=()=>{closeArSheet();$('#arArchitectureActions').hidden=true;if(!$('#abCalibrationSheet').hidden){closeCalibrationKeypad();return;}$('#abCalibrationSheet').hidden=false;studio?.setRoomCalibrationGuides(true);$('#aractual').value=studio?.measurement().actualCm||Math.round(studio?.measurement().correctedCm||100);showCalibrationKeypad();};
let railLayout='';
function fitSelectionTools(){
 const bar=$('#objectQuick'),count=$('#quickMaterialButtons').childElementCount+
  bar.querySelectorAll('.quick-object-actions > button:not([hidden])').length;
 const height=window.visualViewport?.height||innerHeight;
 const key=count+'|'+height+'|'+innerWidth;
 if(railLayout===key)return;
 railLayout=key;
 const rows=Math.max(2,Math.floor((height-205)/47));
 const cols=Math.max(1,Math.ceil(count/rows));
 const compact=height<540||cols>2||innerWidth<420;
 const width=cols*(compact?47:76)+8;
 bar.style.setProperty('--rail-cols',cols);
 bar.style.setProperty('--rail-width',width+'px');
 bar.classList.toggle('compact-rail',compact);
 $('#arMaterialRail').style.setProperty('--rail-offset',(width+15)+'px');
}
function syncQuickMaterialButtons(mesh){
 const host=$('#quickMaterialButtons'),panel=$('#arMaterialRail');
 if(!host)return;
 const id=mesh?.userData?.id??null;
 if(id!==quickMaterialsForId){
  quickMaterialsForId=id;activeQuickMaterialSlot=null;lastQuickMaterialKey='';
  panel.hidden=true;delete panel.dataset.itemKey;
 }
 const slots=materialSlotDescriptors(mesh);
 const key=String(id)+'|'+slots.map(slot=>slot.id+':'+slot.name+':'+slot.role).join('|');
 if(lastQuickMaterialKey===key)return;
 lastQuickMaterialKey=key;
 const icons={fabric:'▧',wood:'▥',metal:'⬡',glass:'◇'};
 const roleLabels={fabric:'پارچه',wood:'چوب',metal:'فلز',glass:'شیشه',gold:'طلاکاری'};
 const counts={},seen={};for(const slot of slots)counts[slot.role]=(counts[slot.role]||0)+1;
 host.closest('.object-quick')?.classList.toggle('many-materials',slots.length>3);
 host.replaceChildren();
 for(const slot of slots){
  const button=document.createElement('button');
  button.type='button';button.dataset.materialSlot=String(slot.id);
  const ordinal=seen[slot.role]=(seen[slot.role]||0)+1;
  if(counts[slot.role]>1)button.dataset.ordinal=fa(ordinal);
  const roleLabel=(roleLabels[slot.role]||slot.name||'متریال')+(slot.role&&counts[slot.role]>1?' '+fa(ordinal):'');
  button.title=roleLabel+' · '+slot.name;
  button.setAttribute('aria-label',roleLabel+' · '+slot.name);
  button.setAttribute('aria-pressed',String(activeQuickMaterialSlot===slot.id));
  const symbol=document.createElement('span');symbol.textContent=icons[slot.role]||'◩';symbol.setAttribute('aria-hidden','true');
  const small=document.createElement('small');small.textContent=roleLabel;
  button.append(symbol,small);
  button.onclick=()=>{
   activeQuickMaterialSlot=activeQuickMaterialSlot===slot.id?null:slot.id;
   host.querySelectorAll('[data-material-slot]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.materialSlot)===activeQuickMaterialSlot)));
   delete panel.dataset.itemKey;updateSelectedMaterialRail(true);
  };
  host.append(button);
 }
}
function updateSelectedMaterialRail(force=false){
 const quick=$('#objectQuick'),host=$('#arMaterialRail'),body=$('#arMaterialRailBody'),mesh=studio?.selected;
 if(!quick||!host||!body)return;
 const slot=activeQuickMaterialSlot;
 if(slot===null||!mesh||(!minimap.expanded&&(!studio.interactive||!studio.placed))||studio.photoMode||quick.hidden){
  host.hidden=true;return;
 }
 const key=mesh.userData.id+':'+slot;
 if(!force&&host.dataset.itemKey===key&&!host.hidden)return;
 host.dataset.itemKey=key;host.hidden=false;
 if(mesh.userData.imported){
  renderMaterialSlotThumbnails(body,studio,mesh,slot,{notify:toast,membership:cloudMembership,beforeChange:target=>{if(studio===target)minimap.checkpoint({outsidePlan:true});}});
 }else{
  const colors=[...themes[themeIndex].colors,'#b6bca2','#70858b','#b79c85','#ae8574','#546356','#5f5753','#efe8df'];
  body.innerHTML='<div class="ar-color-grid">'+colors.map(color=>
   '<button type="button" data-rail-color="'+color+'" title="'+color+'" style="--swatch:'+color+'"><span></span></button>').join('')+'</div>';
  body.querySelectorAll('[data-rail-color]').forEach(btn=>btn.onclick=()=>studio.color(btn.dataset.railColor));
 }
}
function closeRoomCenterMode(){
 $('#roomCenterReticle').hidden=true;$('#roomCenterActions').hidden=true;
 $('#arMoveCenterTool').setAttribute('aria-pressed','false');
}
function updateRoomArControls(){
 const ready=!!studio?.interactive&&!!studio?.placed&&!!studio?.roomPlan&&!studio?.roomPendingPlacement&&!minimap.expanded&&!studio.photoMode;
 $('#roomArControls').hidden=!ready;
 if(!ready){closeRoomCenterMode();return;}
 const shown=studio.roomVisible!==false;
 $('#arRoomVisibility').textContent=shown?'◫ مخفی‌کردن اتاق':'▣ نمایش اتاق';
 $('#arRoomVisibility').setAttribute('aria-pressed',String(!shown));
}
$('#arRoomVisibility').onclick=()=>{
 if(!studio?.interactive||!studio.roomPlan)return;
 const visible=studio.roomVisible===false;
 if(!studio.setDesignedRoomVisible(visible))return;
 if(!visible){studio.setWideView('ar');resetWideViewControls();}
 else if(studio.session){
  const result=studio.setWideView('normal',{natural:true});
  if(result.ok){$('#wideViewMode').value='normal';showWideProjection({horizontal:result.hfov,requestedHorizontal:result.requestedHfov,limited:result.limited});}
 }
 updateRoomArControls();toast(visible?'اتاق نمایش داده شد.':'فقط اتاق مخفی شد؛ مبلمان در AR باقی می‌ماند.');
};
$('#arMoveCenterTool').onclick=()=>{
 if(!studio?.interactive||!studio.roomPlan||!studio.placed)return;
 const active=$('#roomCenterActions').hidden;
 $('#roomCenterActions').hidden=!active;$('#roomCenterReticle').hidden=!active;
 $('#arMoveCenterTool').setAttribute('aria-pressed',String(active));
 if(active)toast('نشانه‌گر وسط صفحه را روی نقطه مطلوب کف بگیر؛ سپس انتقال مرکز را بزن.');
};
$('#roomCenterCancel').onclick=closeRoomCenterMode;
$('#roomCenterConfirm').onclick=()=>{
 if(!studio?.moveRoomCenterToCrosshair()){
  toast('نشانه‌گر باید روی کف باشد؛ دوربین را کمی به سمت زمین بگیر.');return;
 }
 closeRoomCenterMode();toast('مرکز اتاق و تمام مبلمان به نقطه انتخاب‌شده منتقل شد؛ کالیبراسیون A/B حفظ شد.');
};
function updateArchitectureSelection(){
 if(minimap.expanded){$('#arSurfaceActions').hidden=true;return;}
 const selected=studio?.architecture?.selectedSurface(),bar=$('#arSurfaceActions');if(!bar)return;
 bar.hidden=!selected||!studio?.interactive||!studio?.placed||studio.photoMode;
 if(!selected)return;
 $('#arSurfaceName').textContent=selected.kind==='floor'?'کف':selected.kind==='wall'?'دیوار':'پنجره';
 $('#arSurfaceMaterial').hidden=selected.kind==='window';$('#arSurfaceDelete').hidden=selected.kind==='floor';
 if(studio.selected)studio.select(null);activeQuickMaterialSlot=null;$('#objectQuick').hidden=true;$('#arMaterialRail').hidden=true;updateSelectedMaterialRail();
}
$('#arSurfaceMaterial').onclick=()=>showArSheet('colors');
$('#arSurfaceDelete').onclick=()=>{
 const s=studio?.architecture?.selectedSurface();if(!s||s.kind==='floor')return;
 if(studio.architecture.deleteSelected()){closeArSheet();toast('سطح انتخاب‌شده حذف شد.');}
};
$('#arArchitectureConfirm').onclick=()=>{if(!studio?.architecture.confirmWall()){toast('دو نقطه معتبر برای دیوار مشخص کن.');return;}toast('دیوار ثبت شد؛ برای ادامه نقطه بعدی را انتخاب کن.');};
$('#arArchitectureCancel').onclick=()=>{studio?.architecture.cancelPlacement();$('#arArchitectureActions').hidden=true;toast('ترسیم دیوار لغو شد.');};
$('#arArchitectureFinish').onclick=()=>{if(!studio?.architecture.finish()){toast('برای ساخت کف، سه رأس معتبر و بدون تقاطع لازم است.');return;}$('#arArchitectureActions').hidden=true;toast('ابزار معماری بسته شد.');};
$('#arArchitectureUndo').onclick=()=>{if(!studio?.architecture.undo())toast('نقطه‌ای برای بازگشت نیست.');};
$('#arSheetClose').onclick=closeArSheet;
// A short tap on the scene outside the catalog or preset sheet dismisses it. Drag/orbit gestures do not.
let sheetTap=null;
$('#arSurface').addEventListener('pointerdown',e=>{sheetTap=!$('#arToolSheet').hidden&&['add','objects','accessories','set-layouts','set-colors'].includes(arSheetMode)?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;},true);
$('#arSurface').addEventListener('pointerup',e=>{const tap=sheetTap;sheetTap=null;if(tap&&tap.id===e.pointerId&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<10)closeArSheet();},true);
$('#arSurface').addEventListener('pointercancel',()=>{sheetTap=null;},true);
$('#arSceneTool').onclick=()=>showArSheet('objects');
$('#quickUnlock').onclick=()=>{studio?.unlockItem();syncObjectLock();toast('انتخاب آزاد شد.');};
$('#arAddTool').onclick=()=>showArSheet('add');
$('#quickCopy').onclick=()=>{if(studio?.items.length>=MAX_SCENE_ITEMS){toast('ظرفیت صحنه تکمیل شده است.');return;}const item=studio?.duplicateSelected();toast(item?'نسخه دوم کنار آبجکت قبلی ساخته شد.':'در اطراف آبجکت فضای کافی برای کپی وجود ندارد.');};
$('#quickChange').onclick=()=>showArSheet('replace');
$('#quickProps').onclick=()=>showArSheet('features');
$('#quickRotate').onclick=()=>studio?.rotate();
function updateLampPowerControl(){
 const button=$('#quickPower'),mesh=studio?.selected;
 if(!button)return;
 const lamp=!!mesh&&isLamp(mesh.userData.index);
 button.hidden=!lamp;
 if(!lamp)return;
 const on=!!mesh.userData.lampOn;
 button.setAttribute('aria-pressed',String(on));
 button.setAttribute('aria-label',on?'خاموش کردن آباژور':'روشن کردن آباژور');
 button.title=on?'خاموش کردن آباژور':'روشن کردن آباژور';
 button.classList.toggle('is-on',on);
 button.innerHTML='<span aria-hidden="true">'+(on?'☀':'⏻')+'</span><small>'+(on?'روشن':'خاموش')+'</small>';
}
$('#quickPower').onclick=()=>{if(!studio?.selected||!isLamp(studio.selected.userData.index))return;const on=!studio.selected.userData.lampOn;if(studio.setLampOn(on))updateLampPowerControl();};
$('#quickDelete').onclick=()=>{studio?.remove();};
$('#arListTool').onclick=()=>{if(arSheetMode==='set-layouts'||arSheetMode==='set-colors')closeArSheet();else showArSheet('set-layouts');};
$('#arPlanTool').onclick=()=>openRoomPlanner();
$('#arAccessoryTool').onclick=()=>showArSheet('accessories');
$('#arBottomSave').onclick=()=>{if(studio?.setControllers?.size)return showSetSave();if(cloudMembership?.role!=='company_admin'||!activeCloudSetId){toast('ذخیره رسمی فقط برای مدیر شرکت و داخل یک ست فعال است.');return;}showArSheet('save');};
$('#arBottomOpen').onclick=()=>showArSheet(studio?.setControllers?.size?'set-layouts':activeCloudSetId?'cloud-layouts':'saved');
$('#arColorwayTool').onclick=()=>showArSheet(studio?.setControllers?.size?'set-colors':'colorways');
$('#arSettingsTool').onclick=()=>showArSheet('settings');
$('#arPhotoTool').onclick=()=>{
 if(studio?.interactive&&studio.placed)setPhotoMode(true);
};
$('#arRulerTool').onclick=()=>{
 if(!studio||!studio.placed)return;
 studio.setMoveLayoutMode(false);
 closeArSheet();
 const active=studio.setMeasureActive(!studio.measureTool.active);
 $('#arRulerTool').setAttribute('aria-pressed',String(active));$('#measureHint').hidden=!active;
 $('#measureReadout').textContent=active?'نقطه اول را روی کف لمس کن':'';
 if(active)toast('روی دو نقطه از کف لمس کن؛ فاصله برحسب متر نمایش داده می‌شود.');
};
$('#measureClear').onclick=()=>{studio?.clearMeasure();$('#measureReadout').textContent='نقطه اول را روی کف لمس کن';};
function mountVirtualViewport(){
 const host=$('#viewport'),overlay=$('#overlay');if(!host||!overlay)return false;
 // Use a direct body child: launch-page overflow/stacking cannot cover the renderer.
 host.classList.remove('ar-launch-stage');host.classList.add('show-preview','virtual-workspace');
 document.body.insertBefore(host,overlay);
 document.body.classList.add('virtual-workspace-active');
 for(const el of document.querySelectorAll('.launch-actions,#launchLoading'))el.style.setProperty('display','none','important');
 return true;
}
function unmountVirtualViewport(){
 const tools=$('#virtualCameraTools');if(tools){tools.hidden=true;tools.style.display='none';}
 document.body.classList.remove('virtual-workspace-active');$('#overlay').classList.remove('virtual-mode');
 const host=$('#viewport');
 if(host?.classList.contains('virtual-workspace')){
  host.classList.remove('virtual-workspace','show-preview');host.classList.add('ar-launch-stage');
  const section=document.querySelector('#app .ar-launch');if(section)section.prepend(host);else host.remove();
 }
 for(const el of document.querySelectorAll('.launch-actions,#launchLoading'))el.style.removeProperty('display');
}
function enterVirtualMode(){
 if(!studio||studio.session||studio.renderer.xr.isPresenting)return;
 virtualRequested=false;returnToVirtual=false;arStarting=false;
 $('#arError').close();closeChidoMenu();closeArSheet();closeRoomCenterMode();minimap.collapse();
 if(!mountVirtualViewport())return;
 $('#overlay').classList.remove('room-design-offline','cad-active','photography');$('#overlay').classList.add('virtual-mode','floor-ready');$('#overlay').hidden=false;
 if(!studio.enterVirtual()){unmountVirtualViewport();return;}
 if(pendingGalleryView){const v=pendingGalleryView;pendingGalleryView=null;if(v.position?.length===3&&v.target?.length===3&&[...v.position,...v.target].every(Number.isFinite)){studio.camera.position.fromArray(v.position);studio.virtualTarget.fromArray(v.target);if(Number.isFinite(v.fov)&&v.fov>0&&v.fov<180)studio.camera.fov=v.fov;studio.camera.updateProjectionMatrix();if(v.quaternion?.length===4&&v.quaternion.every(Number.isFinite))studio.camera.quaternion.fromArray(v.quaternion).normalize();else studio.camera.lookAt(studio.virtualTarget);studio.camera.updateMatrixWorld(true);}}
 const surface=$('#arSurface');if(surface){surface.style.touchAction='none';surface.style.pointerEvents='auto';}
 let cameraTools=$('#virtualCameraTools');if(!cameraTools){cameraTools=document.createElement('div');cameraTools.id='virtualCameraTools';cameraTools.style.cssText='position:absolute;right:12px;bottom:calc(95px + env(safe-area-inset-bottom));z-index:30;display:flex;gap:5px;pointer-events:auto;direction:ltr';for(const [label,action] of [['+',()=>studio?.orbitVirtual(0,0,.8)],['−',()=>studio?.orbitVirtual(0,0,1.25)],['⌂',()=>studio?.resetVirtualView()]]){const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='width:44px;height:44px;border:1px solid #a8b3aa;border-radius:10px;background:#f4f0e5;color:#284c40;font-size:23px';b.onclick=action;cameraTools.append(b);}$('#overlay').append(cameraTools);}cameraTools.hidden=false;cameraTools.style.display='flex';
 $('#scanReadiness').hidden=true;$('#confirmFloor').hidden=true;$('#arDock').hidden=false;$('#arDock').classList.add('ready');$('#arBottomActions').hidden=false;$('#arMiniMap').hidden=false;$('#arEditControls').hidden=true;$('#arSettings').hidden=true;
 $('#roomPlaceActions').hidden=true;closeCalibrationKeypad();$('#abInline').hidden=true;calibrationPrompted=true;
 $('#arStatus').textContent='نمایش سه‌بعدی';$('#switchToVirtual').hidden=true;$('#menuVirtual').hidden=true;$('#resetAR').textContent='اسکن کف ↻';$('#chidoMenuContinue').textContent='ادامه چیدمان';$('#chidoMenuHome').textContent='بازگشت به صفحه اصلی';
 $('#wideViewMode').disabled=false;$('#wideViewMode').value='ar';$('#wideViewMode').options[0].textContent='نمای عادی';$('#wideNatural').disabled=false;$('#wideViewHint').textContent='میدان دید دوربین سه‌بعدی';$('#launchLoading').hidden=true;
 updateCloudControls();updateRoomArControls();updateObjects();minimap.requestRender();studio.resize();const current=studio;requestAnimationFrame(()=>{if(studio===current&&current.virtualMode){current.resize();current.drawVirtualFrame();}});
}
async function requestVirtualMode(){
 virtualRequested=true;
 if(!studio)return;
 if(studio.session){try{await endXRSession(studio.session);if(studio.session&&!studio.renderer.xr.isPresenting)studio.endSession();}catch{virtualRequested=false;toast('پایان نشست AR ممکن نشد؛ دوباره تلاش کن.');}return;}
 if(arStarting)return;
 enterVirtualMode();
}
$('#continueVirtualScan').onclick=requestVirtualMode;
$('#continueVirtualError').onclick=requestVirtualMode;
$('#switchToVirtual').onclick=requestVirtualMode;
$('#menuVirtual').onclick=()=>{closeChidoMenu();void requestVirtualMode();};
function handleARReport(report){
 arReport=report;if(minimap.expanded){if(studio?.session)void ensureLivePublisher();return;}refreshDebugPanel();
 const scanBox=$('#scanReadiness');
 scanBox.hidden=report.placed;
 if(!report.placed){
  let progress=12,label='راه‌اندازی ردیابی…';
  if(report.tracking){progress=35;label='دوربین آماده است؛ آرام به سمت کف حرکت بده';}
  if(report.scanHits>0){progress=60;label='برخورد با سطح ثبت شد؛ بررسی نقاط کف';}
  if(report.validHits>0){progress=78;label='نقاط افقی دریافت شدند';}
  if(report.hit){progress=100;label='کف پیشنهادی آماده است؛ تثبیت را بزن';}
  $('#scanProgress').value=progress;
  $('#scanPercent').textContent=fa(progress)+'٪';
  $('#scanStage').textContent=label;
 }

 const scanInfo=(!report.placed&&report.scanDrop!==null)?` · raw ${report.scanHits} · valid ${report.validHits} · cluster ${report.inlierHits} · vertical ${report.scanDrop.toFixed(2)}m · ray ${report.scanDistance.toFixed(2)}m`:'';
 $('#arSettingsFPS').textContent=String(report.fps??'—')+' FPS';
 $('#diagnostics').textContent=`${report.objects} objects · visible ${report.visible} · ${report.fps} FPS · tracking ${report.tracking?'OK':'LOST'} · hit ${report.placed?'LOCKED':report.hit?'READY':'SEARCH'} · placed ${report.placed?'YES':'NO'} · anchor ${report.anchor} · light ${report.light} · depth ${report.depth}${scanInfo}`;
 $('#confirmFloor').hidden=report.placed;$('#confirmFloor').disabled=!report.hit||!report.tracking;
 $('#confirmFloor').textContent=report.hit?'تثبیت کف و ورود به چیدمان':'در حال شناسایی کف…';
 $('#arEditControls').hidden=true;
 $('#arSettings').hidden=!(report.placed&&arSheetMode==='settings');
 $('#arDock').hidden=!report.placed&&!minimap.expanded;$('#arMiniMap').hidden=!report.placed&&!minimap.expanded;$('#arBottomActions').hidden=!report.placed&&!minimap.expanded;updateCloudControls();if(report.placed){minimap.requestRender();if(!calibrationPrompted&&!studio?.roomPendingPlacement&&!minimap.expanded){calibrationPrompted=true;$('#abCalibrationSheet').hidden=false;}}else $('#abInline').hidden=true;
 if(studio?.session)void ensureLivePublisher();
 $('#arDock').classList.toggle('ready',report.placed);
 const wideSelect=$('#wideViewMode');wideSelect.options[0].textContent='AR واقعی';wideSelect.disabled=!report.placed||!studio?.hasOverlay;
 $('#wideNatural').disabled=wideSelect.disabled;
 if(!report.placed)resetWideViewControls();
 if(report.placed&&roomWaitingForFloor){roomWaitingForFloor=false;toast('کف تثبیت شد. برای وارد کردن اتاق، دکمه «قرار دادن اتاق» را بزن.');}
 $('#roomPlaceActions').hidden=!report.placed||!studio?.roomPlan||!studio?.roomPendingPlacement||minimap.expanded;
 updateRoomArControls();
 $('#overlay').classList.toggle('floor-ready',report.placed);
 if(!report.placed){closeArSheet();$('#measureHint').hidden=true;}
 updateMeasurements();
}
async function startAR(basic=false,incomingSession=null){if(!studio||studio.session||arStarting)return;returnToVirtual=!!studio.virtualMode;closeRoomPlanner();studio.leaveVirtual();unmountVirtualViewport();$('#switchToVirtual').hidden=false;$('#menuVirtual').hidden=false;$('#resetAR').textContent='اسکن مجدد ↻';$('#chidoMenuContinue').textContent='ادامه چیدمان در AR';$('#chidoMenuHome').textContent='خروج از AR و صفحه اصلی';$('#overlay').classList.remove('room-design-offline','floor-ready');arStarting=true;calibrationPrompted=false;const launchingStudio=studio;const button=$('#startAR');button.disabled=true;$('#arError').close();try{$('#overlay').hidden=false;$('#roomPlaceActions').hidden=true;$('#confirmFloor').hidden=false;$('#confirmFloor').disabled=true;$('#arEditControls').hidden=true;$('#arDock').hidden=true;$('#objectQuick').hidden=true;$('#scanReadiness').hidden=false;$('#scanProgress').value=12;$('#scanStage').textContent='راه‌اندازی AR…';$('#scanPercent').textContent='۱۲٪';closeArSheet();$('#arSettings').hidden=true;$('#arStatus').textContent='در حال شناسایی کف…';resetWideViewControls();const result=await launchingStudio.startAR(message=>$('#arStatus').textContent=message,handleARReport,basic,{},incomingSession);if(studio!==launchingStudio||!launchingStudio.session)return;if(virtualRequested){await endXRSession(launchingStudio.session);return;}if(!result.hasOverlay){await endXRSession(launchingStudio.session);throw Object.assign(new Error('دستگاه DOM Overlay را فعال نکرده است؛ کنترل اسکن و تثبیت کف بدون آن قابل نمایش نیست.'),{name:'NotSupportedError',xrStage:'overlay'});}$('#overlay').hidden=false;$('#launchProgress').value=3;$('#launchStage').textContent='نشست AR آماده شد؛ کف را اسکن کن.';studio.setDebugVisible(debugEnabled);updateObjects();}catch(error){if(studio!==launchingStudio)return;$('#overlay').hidden=true;$('#arDock').hidden=true;button.hidden=false;$('#launchStage').textContent='ورود به AR ناموفق بود؛ جزئیات را بررسی کن.';const failure=explainXR(error);if(demoMode)demoTour?.arFailed(error);lastXRErrorReport=JSON.stringify({version:'0.4.1',mode:basic?'basic':'full',stage:failure.stage,name:failure.name,message:failure.detail,secureContext:isSecureContext,webXR:!!navigator.xr,supportCheck:supported,userAgent:navigator.userAgent},null,2);$('#arErrorMessage').textContent=failure.message;$('#arErrorDetails').textContent=lastXRErrorReport;if(virtualRequested||returnToVirtual||!supported||error?.name==='NotSupportedError'||error?.xrStage==='availability'){virtualRequested=true;if(!studio.session)enterVirtualMode();else if(!studio.renderer.xr.isPresenting)studio.endSession();toast('واقعیت افزوده در دسترس نیست؛ چیدمان در نمایش سه‌بعدی ادامه دارد.');}else $('#arError').showModal();console.error(error);}finally{arStarting=false;button.disabled=false;if(virtualRequested&&!studio?.session&&studio===launchingStudio)enterVirtualMode();}}
function openRoomPlanner(){
 try{
 if(!studio)return;
 if(minimap.expanded){$('#arMiniMap').hidden=false;return;}
 closeArTVControls();closeCalibrationKeypad();
 closeRoomCenterMode();$('#arMaterialRail').hidden=true;
 closeRoomFinishPicker();
 if(!studio.roomPlan&&!studio.architecture?.data?.scanProjection&&!studio.setRoomPlan(defaultRoomPlan())){
  toast('ساخت اتاق انجام نشد.');return;
 }
 if(!studio.session&&!studio.virtualMode)enterVirtualMode();
 closeChidoMenu();closeArSheet();
 closeCalibrationKeypad();
 $('#objectQuick').hidden=true;$('#arSurfaceActions').hidden=true;$('#arArchitectureActions').hidden=true;$('#roomArControls').hidden=true;$('#abInline').hidden=true;
 const offline=!studio.session&&!studio.interactive;
 studio.cancelGesture();
 $('#overlay').hidden=false;$('#overlay').classList.toggle('room-design-offline',offline);
 $('#arMiniMap').hidden=false;$('#roomPlaceActions').hidden=true;
 minimap.setExpanded(true);
 $('#arDock').hidden=false;$('#arBottomActions').hidden=false;cadObjectKey='';studio.onSelectionScreen?.();
 if(!minimap.expanded||$('#arMiniMap').hidden)throw Error('پنجره پلان پس از باز کردن قابل نمایش نشد.');
 }catch(error){
  console.error('Chido 2D planner opening failed',error);
  if(minimap.expanded){try{minimap.setExpanded(false);}catch{studio?.setPlanViewActive?.(false);}}
  // Keep the session alive, expose the failure rather than swallowing the tap.
  $('#arMiniMap').hidden=false;
  $('#overlay').hidden=false;
  toast('بازکردن نقشه ناموفق بود: '+(error?.message||'خطای ناشناخته'));
 }
}
function closeRoomPlanner(){
 closeRoomTemplates();closeRoomFinishPicker();closeArSheet();
 minimap.collapse();
 $('#overlay').classList.remove('cad-active','room-design-offline');
 if(!studio?.interactive){$('#overlay').hidden=true;$('#arMiniMap').hidden=true;}
 else{$('#overlay').hidden=false;$('#arMiniMap').hidden=!studio?.placed;}
 if(studio?.session){if(arReport)handleARReport(arReport);$('#roomPlaceActions').hidden=!studio.placed||!studio.roomPlan||!studio.roomPendingPlacement;}else if(studio?.virtualMode)updateRoomArControls();
}
function showDesignedRoom3D(){
 if(!studio?.roomPlan&&!studio?.architecture?.data?.scanProjection){toast('ابتدا ابعاد اتاق را ثبت کن.');return;}
 if(studio.architecture?.data?.scanProjection&&!studio.roomPlan){closeRoomPlanner();if(!studio.virtualMode)enterVirtualMode();studio.fitVirtual();minimap.requestRender();return;}
 if(!studio.session){if(studio.virtualMode){closeRoomPlanner();studio.flushRoomGeometry();studio.setDesignedRoomVisible(true);studio.fitVirtual();updateRoomArControls();minimap.requestRender();}else enterVirtualMode();return;}
 closeRoomPlanner();studio.flushRoomGeometry();
 if(!studio.placed){toast('اسکن کف را انجام بده و «تثبیت کف» را بزن؛ نشست AR باز می‌ماند.');return;}
 if(studio.roomPendingPlacement){
  $('#roomPlaceActions').hidden=false;
  toast('کف آماده است؛ اکنون «قرار دادن اتاق» را بزن.');
 }else{
  studio.setWideView('ar');resetWideViewControls();
  updateRoomArControls();
  toast('اتاق با جانمایی قبلی نمایش داده شد؛ نیازی به جانمایی دوباره نیست.');
 }
}
function startScanFromRoom(){
 if(!studio)return;
 if(studio.session){showDesignedRoom3D();return;}
 roomWaitingForFloor=true;
 closeRoomPlanner();
 void startAR(false);
}
$('#placeDesignedRoom').onclick=()=>{
 if(!studio?.placeDesignedRoom()){toast('برای قرار دادن اتاق ابتدا کف را تثبیت کن.');return;}
 $('#roomPlaceActions').hidden=true;
 closeCalibrationKeypad();
 studio.setWideView('ar');resetWideViewControls();
 updateRoomArControls();
 toast('اتاق در همان نمای عادی AR قرار گرفت.');
};
$('#editDesignedRoom').onclick=()=>openRoomPlanner();
function showRoomTVPicker(){
 if(!studio?.roomPlan||minimap.expanded||!studio.placed)return;
 const host=$('#arTvControls');if(!host)return;
 const plan=studio.roomPlan;
 const channels=[['nature','طبیعت'],['fireplace','شومینه'],['abstract','انتزاعی']];
 const finishes=[['walnut','گردویی'],['nero','سنگ مشکی'],['lacquer','لاک تیره']];
 const buttons=(data,attr,current)=>data.map(([id,label])=>
  '<button type="button" '+attr+'="'+id+'" class="'+(current===id?'selected':'')+'">'+label+'</button>').join('');
 host.hidden=false;
 host.innerHTML='<div class="tv-controls-head"><strong>تلویزیون</strong><button type="button" data-tv-close aria-label="بستن تنظیمات">×</button></div>'+
  '<div class="tv-controls-group"><small>تصویر</small><div class="tv-options">'+buttons(channels,'data-tv-channel',plan.tvChannel||'nature')+'</div></div>'+
  '<div class="tv-controls-group"><small>کنسول</small><div class="tv-options">'+buttons(finishes,'data-tv-console',plan.consoleFinish||'walnut')+'</div></div>'+
  '<label class="tv-power"><input type="checkbox" data-tv-power '+(plan.tvOn!==false?'checked':'')+'> روشن</label>';
 host.querySelector('[data-tv-close]').onclick=closeArTVControls;
 host.querySelectorAll('[data-tv-channel]').forEach(button=>button.onclick=()=>{
  if(studio.updateRoomTVSettings({tvChannel:button.dataset.tvChannel}))showRoomTVPicker();
 });
 host.querySelectorAll('[data-tv-console]').forEach(button=>button.onclick=()=>{
  if(studio.updateRoomTVSettings({consoleFinish:button.dataset.tvConsole}))showRoomTVPicker();
 });
 host.querySelector('[data-tv-power]').onchange=e=>{
  if(studio.updateRoomTVSettings({tvOn:e.target.checked}))showRoomTVPicker();
 };
}
function closeArTVControls(){
 const host=$('#arTvControls');if(host){host.hidden=true;host.replaceChildren();}
}
function closeRoomTemplates(){
 const panel=$('#roomTemplatesPanel');if(panel)panel.hidden=true;
}
function toggleRoomTemplates(){
 const panel=$('#roomTemplatesPanel');if(!panel||!minimap.expanded)return;
 const open=panel.hidden;closeRoomFinishPicker();panel.hidden=!open;
 if(open)panel.querySelector('[data-close-templates]').onclick=closeRoomTemplates;
}
function closeRoomFinishPicker(){
 const host=$('#roomFinishPicker');
 if(host){host.hidden=true;host.replaceChildren();host.dataset.kind='';}
}
function cycleRoomFinish(kind){
 closeRoomTemplates();
 if(!studio?.roomPlan){toast('ابتدا اتاق را ایجاد کن.');return;}
 const host=$('#roomFinishPicker');if(!host||!minimap.expanded)return;
 if(!host.hidden&&host.dataset.kind===kind){closeRoomFinishPicker();return;}
 const presets=kind==='floor'?FLOOR_FINISHES:WALL_FINISHES;
 const key=kind==='floor'?'floorMaterial':'wallMaterial';
 const current=studio.architecture.data[key];
 host.dataset.kind=kind;host.hidden=false;
 host.innerHTML='<div class="picker-header"><strong>'+(kind==='floor'?'جنس و رنگ کف · Gemini':'رنگ گچ دیوار · Gemini')+'</strong><button type="button" data-close-finish>بستن ×</button></div>'+
  '<div class="finish-options">'+presets.map(item=>
   '<button type="button" data-room-finish="'+item.id+'" class="'+(current===item.id?'selected':'')+'">'+
   '<img src="'+finishPreviewDataUrl(item.id)+'" alt="">'+item.label+'</button>').join('')+'</div>';
 host.querySelector('[data-close-finish]').onclick=closeRoomFinishPicker;
 host.querySelectorAll('[data-room-finish]').forEach(button=>button.onclick=()=>{
  const id=button.dataset.roomFinish;
  studio.flushRoomGeometry();
  studio.architecture.data[key]=id;
  studio.architecture.refresh();
  studio.changed();
  closeRoomFinishPicker();
  toast((kind==='floor'?'کف: ':'دیوار: ')+presets.find(item=>item.id===id).label);
 });
}
function resetWideViewControls(){
 const select=$('#wideViewMode');if(select){select.value='ar';select.disabled=true;}
 const natural=$('#wideNatural');if(natural)natural.disabled=true;
 const hint=$('#wideViewHint');if(hint)hint.textContent='نمای دوربین واقعی · بدون تغییر مقیاس';
}
function showWideProjection({horizontal,requestedHorizontal,limited}){
 const actual=Math.round(horizontal);
 $('#wideViewHint').textContent=limited
  ?`طبیعی · دید افقی ${actual}° (از ${requestedHorizontal}°) · ارتفاع واقعی ثابت`
  :`دید افقی ${actual}° · Pose زنده XR · مقیاس ۱:۱`;
}
function applyWideMode(){
 const select=$('#wideViewMode'),mode=select.value;
 const outcome=studio?.setWideView(mode,{natural:$('#wideNatural').checked})||
  {ok:false,reason:'جلسه AR فعال نیست.'};
 if(!outcome.ok){select.value=studio?.wideMode||'ar';toast(outcome.reason);return;}
 if(mode==='ar')$('#wideViewHint').textContent=studio?.virtualMode?'میدان دید دوربین سه‌بعدی':'تصویر دوربین واقعی · ردیابی AR';
 else showWideProjection({horizontal:outcome.hfov,requestedHorizontal:outcome.requestedHfov,limited:outcome.limited});
}

$('#wideViewMode').onchange=applyWideMode;
$('#wideNatural').onchange=()=>{if(studio?.interactive&&studio.wideMode!=='ar')applyWideMode();};
function syncRoomLookControls(){
 const area=$('#roomLookSettings'),look=studio?.roomPlan?.roomLook;
 area.hidden=!look;
 if(!look)return;
 const values=[['roomDaylightIntensity','roomDaylightValue',look.daylight,'×'],
  ['roomIblIntensity','roomIblValue',look.ibl,''],
  ['roomPlasterDetail','roomPlasterValue',look.plasterDetail,'×']];
 for(const [id,out,v,unit] of values){
  $('#'+id).value=String(v);
  $('#'+out).textContent=Number(v).toLocaleString('fa-IR',{minimumFractionDigits:2,maximumFractionDigits:2})+unit;
 }
}
for(const [id,key] of [['roomDaylightIntensity','daylight'],['roomIblIntensity','ibl'],['roomPlasterDetail','plasterDetail']]){
 $('#'+id).oninput=e=>{
  if(studio?.updateRoomLookSettings({[key]:Number(e.target.value)})){syncRoomLookControls();scheduleDraftSave();}
 };
}
$('#autoRenderQuality').onchange=()=>{
 studio?.wideView?.setAutoQuality($('#autoRenderQuality').checked);
};

let debugEnabled=false;
function refreshDebugPanel(){
 const panel=$('#arDebugPanel');if(!panel||panel.hidden||!studio)return;
 $('#debugReadout').textContent=studio.debugView.summary();
}
function setDebug(enabled){
 debugEnabled=!!enabled;
 $('#arDebugPanel').hidden=!debugEnabled;
 
 studio?.setDebugVisible(debugEnabled);
 if(debugEnabled)refreshDebugPanel();
}
function saveDebugJSON(){
 if(!studio)return;
 const data={...studio.debugExport(),runtime:runtimeHealth()};
 const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;
 a.download='chido-ar-diagnostics-'+Date.now()+'.json';document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),5000);
 toast('گزارش JSON ذخیره شد؛ آن را در گفتگو بفرست.');
}
function openGitHubDebugIssue(){
 if(!studio)return;
 const data=studio.debugExport(),last=studio.debugView.lastState;
 const body=['## CHIDO AR diagnostic report','Version: v0.3.4','Started: '+(data.startedAt||'unknown'),'','### Latest readout','```',studio.debugView.summary(),'```','','### Events','```',JSON.stringify(data.events.slice(-12),null,2),'```','','### Device test notes','(Describe whether the floor was above or below the carpet.)','','The full time-series log is available via the Save JSON button. Attach it manually if needed.'].join('\\n');
 const url='https://github.com/MaxLightner/chidoset/issues/new?title='+encodeURIComponent('AR floor detection debug report')+'&body='+encodeURIComponent(body);
 window.open(url,'_blank','noopener');
}

$('#debugHide').onclick=()=>setDebug(false);
$('#debugSave').onclick=saveDebugJSON;
$('#debugGithub').onclick=openGitHubDebugIssue;
let cameraObjectURLs=[],cameraBusy=false,cameraActive=false;
function cameraPhotoURL(blob){
 const url=URL.createObjectURL(blob);cameraObjectURLs.push(url);return url;
}
function clearCameraURLs(){cameraObjectURLs.forEach(URL.revokeObjectURL);cameraObjectURLs=[];}
function galleryFilename(p){return 'chido-'+p.id+(p.blob.type==='image/webp'?'.webp':p.blob.type==='image/png'?'.png':'.jpg');}
async function visibleGalleryPhotos(){return (await photos()).filter(p=>demoMode?p.owner===studioOwner():!p.owner||p.owner===studioOwner());}
async function openGalleryScene(p){if(!p.sceneRecord?.scene||(p.owner&&p.owner!==studioOwner()))return;pendingGalleryScene=structuredClone(p.sceneRecord);virtualRequested=true;roomDesignOnLaunch=false;setPhotoMode(false);if(studio?.session){try{await endXRSession(studio.session);}catch(error){pendingGalleryScene=null;virtualRequested=false;toast('برای باز کردن عکس ابتدا از AR خارج شوید.');}return;}if(location.hash==='#studio')void render({reuseCatalog:true});else location.hash='studio';}
async function shareGalleryPhoto(p){const file=new File([p.blob],galleryFilename(p),{type:p.blob.type});try{if(navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({files:[file],title:'چیدو'});return;}toast('اشتراک‌گذاری مستقیم عکس در این مرورگر پشتیبانی نمی‌شود.');}catch(e){if(e.name!=='AbortError')toast('اشتراک‌گذاری انجام نشد.');}}
async function cameraShots(){
 // Imported images, device gallery photos and earlier uploads are not shown here.
 return (await visibleGalleryPhotos()).filter(photo=>isCameraPhoto(photo)).sort((a,b)=>b.date-a.date);
}
async function updateCameraLast(){
 if(!cameraActive)return;
 try{
  const latest=(await cameraShots())[0],image=$('#cameraLastImage'),placeholder=$('#cameraLastPlaceholder');
  clearCameraURLs();
  image.hidden=!latest;placeholder.hidden=!!latest;
  if(latest)image.src=cameraPhotoURL(latest.blob);else image.removeAttribute('src');
 }catch{cameraNotice('دسترسی به عکس‌های چیدو ممکن نیست.');}
}
function cameraNotice(message){
 const el=$('#cameraNotice');el.textContent=message;el.hidden=false;
}
function setPhotoMode(enabled){
 if(!studio)return;
 cameraActive=!!enabled;
 if($('#cameraFallback'))$('#cameraFallback').hidden=true;
 if(enabled){
  minimap.collapse();
  closeArSheet();
  $('#cameraGallery').hidden=true;
  $('#cameraMode').classList.remove('gallery-open','capturing');
  $('#cameraNotice').hidden=true;
  studio.setPlacementEnabled(false);
 }
 studio.setPhotoMode(enabled);
 $('#overlay').classList.toggle('photography',enabled);
 $('#cameraMode').hidden=!enabled;if(enabled){closeCalibrationKeypad();$('#arArchitectureActions').hidden=true;}else if(studio?.architecture?.mode){$('#arArchitectureActions').hidden=false;}
 $('#objectQuick').hidden=true;
 $('#arMiniMap').hidden=enabled||!studio.placed;
 $('#arBottomActions').hidden=enabled||!studio.placed;
 if(enabled)$('#abInline').hidden=true;
 if(enabled){updateCameraLast();}else{
  $('#cameraGallery').hidden=true;
  $('#cameraMode').classList.remove('gallery-open','capturing');
  clearCameraURLs();
 }
 updateArchitectureSelection();
}
$('#cameraClose').onclick=()=>setPhotoMode(false);
$('#cameraGalleryBack').onclick=()=>{
 $('#cameraGallery').hidden=true;$('#cameraMode').classList.remove('gallery-open');
};
$('#cameraLast').onclick=()=>openCameraGallery();
async function openCameraGallery(){
 if(!cameraActive)return;
 $('#cameraGallery').hidden=false;$('#cameraMode').classList.add('gallery-open');
 const host=$('#cameraGalleryItems');host.replaceChildren();
 try{
  const shots=await cameraShots();
  if(!cameraActive||$('#cameraGallery').hidden)return;
  $('#cameraGalleryCount').textContent=fa(shots.length);
  if(!shots.length){
   host.textContent='هنوز عکسی با شاتر چیدو ثبت نشده است.';
   return;
  }
  for(const record of shots){
   const card=document.createElement('article');card.className='camera-shot-card';
   const img=document.createElement('img');img.src=cameraPhotoURL(record.blob);img.alt='عکس چیدو';
   const actions=document.createElement('div');actions.className='camera-shot-actions';
   if(record.sceneRecord?.scene){const reopen=document.createElement('button');reopen.type='button';reopen.textContent='باز کردن سه‌بعدی';reopen.onclick=()=>openGalleryScene(record);actions.append(reopen);}
   const del=document.createElement('button');del.textContent='حذف';del.onclick=async()=>{
    if(!confirm('این عکس از گالری چیدو حذف شود؟'))return;
    await removePhoto(record.id);await updateCameraLast();await openCameraGallery();
   };
   const share=document.createElement('button');share.type='button';share.textContent='اشتراک‌گذاری';share.onclick=()=>shareGalleryPhoto(record);actions.append(share,del);card.append(img,actions);host.append(card);
  }
 }catch{host.textContent='گالری چیدو در این مرورگر در دسترس نیست.';}
}
$('#cameraImport').onchange=async e=>{
 const file=e.target.files?.[0];if(!file)return;
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024){cameraNotice('فرمت یا حجم عکس مناسب نیست.');return;}
 try{await savePhoto(file,CAMERA_PHOTO_KIND,null,studioOwner());await updateCameraLast();$('#cameraFallback').hidden=true;cameraNotice('عکس در گالری خصوصی چیدو ذخیره شد.');}
 catch{cameraNotice('ذخیره عکس ممکن نشد.');}
 finally{e.target.value='';}
};
$('#cameraShutter').onclick=async()=>{
 if(!studio?.interactive||!cameraActive||cameraBusy)return;
 cameraBusy=true;$('#cameraShutter').disabled=true;$('#cameraNotice').hidden=true;
 try{
  // WebXR Raw Camera Access: compose the camera frame with actual rendered furniture.
  // No display capture, screen-share prompt or OS screenshot is used.
  const record=currentSceneRecord(),owner=studioOwner(),current=studio;
  if(current.virtualMode)record.view={position:current.camera.position.toArray(),target:current.virtualTarget.toArray(),quaternion:current.camera.quaternion.toArray(),fov:current.camera.fov};
  const {width,height}=$('#arSurface').getBoundingClientRect();
  const ratio=(width>0&&height>0)?width/height:innerWidth/innerHeight;
  const blob=current.virtualMode?await current.snapshot():await current.capturePhoto(ratio);
  if(studio!==current||studioOwner()!==owner)return;
  await savePhoto(blob,CAMERA_PHOTO_KIND,record,owner);
  await updateCameraLast();
  $('#cameraShutter').classList.add('flash');
  setTimeout(()=>$('#cameraShutter').classList.remove('flash'),240);
  cameraNotice('کپچر داخلی با مبلمان در گالری چیدو ذخیره شد.');
 }catch(error){
  cameraNotice(error?.message||'کپچر داخلی عکس انجام نشد.');
  // A failed internal capture must not create an unrelated image-only record.
  $('#cameraFallback').hidden=true;
 }finally{
  $('#cameraMode').classList.remove('capturing');
  cameraBusy=false;$('#cameraShutter').disabled=false;
 }
};
$('#closeARError').onclick=()=>$('#arError').close();$('#basicAR').onclick=()=>startAR(true);$('#copyARError').onclick=async()=>{try{await navigator.clipboard.writeText(lastXRErrorReport);toast('گزارش کپی شد.');}catch{toast('از جزئیات خطا عکس بگیر.');}};
function closeChidoMenu(){
 chidoMenuOpen=false;
 $('#chidoMenuSheet').hidden=true;
 $('#chidoMenuBlank').dataset.confirm='';
 $('#chidoMenuBlank').textContent='＋ ایجاد صحنه خالی';
 $('#homeAR').setAttribute('aria-expanded','false');
}
function toggleChidoMenu(){
 if(!studio?.interactive)return;
 if(chidoMenuOpen){closeChidoMenu();return;}
 chidoMenuOpen=true;
 $('#chidoMenuSheet').hidden=false;
 $('#homeAR').setAttribute('aria-expanded','true');
 minimap.collapse();closeArSheet();$('#objectQuick').hidden=true;
}
$('#overlay').addEventListener('beforexrselect',event=>event.preventDefault());
$('#homeAR').onclick=toggleChidoMenu;
$('#menuScanAR').onclick=()=>{closeChidoMenu();$('#resetAR').click();};
$('#menuSimpleScan').onclick=()=>{closeChidoMenu();void openProjectionScanner();};
$('#chidoMenuContinue').onclick=closeChidoMenu;
$('#chidoMenuDesign').onclick=()=>{if(demoMode)return;closeChidoMenu();openRoomPlanner();};
$('#openPlanAR').onclick=()=>{if(!demoMode)openRoomPlanner();};
function closeProjectionScanner(resume=true){
 if(!projectionFrame)return;
 const frame=projectionFrame,owner=projectionStudio;projectionFrame=null;projectionStudio=null;projectionCloseButton?.remove();projectionCloseButton=null;frame.remove();
 if(resume&&studio===owner&&owner.virtualMode){owner.renderer.setAnimationLoop((time,frame)=>owner.frame(time,frame));owner.resize();owner.drawVirtualFrame();}
}
async function openProjectionScanner(){
 if(!studio||projectionFrame||projectionOpening||arStarting)return;
 projectionOpening=true;
 try{
  if(studio.session){await requestVirtualMode();if(studio.session||studio.renderer.xr.isPresenting){toast('ابتدا نشست واقعیت افزوده را ببندید.');return;}}
  if(!studio.virtualMode)enterVirtualMode();
  if(!studio.virtualMode)return;
  closeRoomPlanner();closeChidoMenu();closeArSheet();studio.cancelGesture();
  const frame=document.createElement('iframe');frame.id='chidoProjectionScanner';frame.title='اسکنر محیط چیدو';frame.allow='camera; gyroscope; accelerometer';frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483000;background:#101917;pointer-events:auto';
  frame.src='./scanner/index.html?embed=1&v=20261220mat1';
  projectionFrame=frame;projectionStudio=studio;studio.renderer.setAnimationLoop(null);document.body.append(frame);
  const back=document.createElement('button');back.type='button';back.textContent='بازگشت';back.style.cssText='position:fixed;top:max(10px,env(safe-area-inset-top));left:10px;z-index:2147483001;background:#243832;color:white;border:1px solid #597069;border-radius:10px;font-size:16px;min-height:44px;padding:8px 12px';back.onclick=()=>closeProjectionScanner();projectionCloseButton=back;document.body.append(back);
 }catch(error){closeProjectionScanner();toast('باز کردن اسکنر انجام نشد: '+(error?.message||'خطای نامشخص'));}
 finally{projectionOpening=false;}
}
window.addEventListener('message',event=>{
 if(!projectionFrame||event.origin!==location.origin||event.source!==projectionFrame.contentWindow)return;
 if(event.data?.type==='CHIDO_PROJECTION_CLOSE'){closeProjectionScanner();return;}
 if(event.data?.type!=='CHIDO_PROJECTION_RESULT'||studio!==projectionStudio)return;
 try{
  if(!studio.applyProjectedRoom(event.data.payload))throw Error('نتیجه اسکن معتبر نیست.');
  closeProjectionScanner(false);enterVirtualMode();studio.fitVirtual();minimap.requestRender();persistDraft();toast('اتاق اسکن‌شده آماده چیدمان است.');
 }catch(error){closeProjectionScanner();if(studio?.virtualMode)studio.renderer.setAnimationLoop((time,frame)=>studio.frame(time,frame));toast('انتقال اسکن ناموفق بود: '+(error?.message||'خطای نامشخص'));}
});
$('#openProjectionScanner').onclick=()=>void openProjectionScanner();
$('#chidoMenuSave').onclick=()=>{closeChidoMenu();if(studio?.setControllers?.size){showSetSave();return;}if(cloudMembership?.role!=='company_admin'||!activeCloudSetId){toast('ذخیره رسمی فقط برای مدیر شرکت و داخل یک ست فعال است.');return;}if(!studio?.placed){toast('ابتدا کف را تثبیت کن.');return;}showArSheet('save');};
$('#chidoMenuBlank').onclick=()=>{
 if(!studio?.placed){toast('ابتدا کف را تثبیت کن.');return;}
 const button=$('#chidoMenuBlank');
 if(studio.items.length&&button.dataset.confirm!=='yes'){
  button.dataset.confirm='yes';button.textContent='تأیید پاک کردن چیدمان و شروع صحنه خالی';return;
 }
 layout='empty';activeSavedLayoutId=null;sceneMemory=null;clearDraft();clearRecovery(cloudMembership);studio.clear();
 closeChidoMenu();minimap.requestRender();toast('صحنه خالی آماده است؛ مبلمان جدید اضافه کن.');
};
function finishChidoHomeExit(){
 recordRuntime('home-exit-check',studio?.renderer,'requested='+homeExitRequested+' session='+!!studio?.session);
 if(!homeExitRequested||studio?.session||studio?.renderer.xr.isPresenting)return;
 homeExitRequested=false;homeExitBusy=false;
 if(homeExitFallback!==null){clearTimeout(homeExitFallback);homeExitFallback=null;}
 $('#chidoMenuHome').disabled=false;
 $('#overlay').hidden=true;
 // Navigate only after the native XR event has returned and Studio has finished cleanup.
 history.replaceState(null,'',location.pathname+location.search+'#welcome');
 recordRuntime('home-navigation-start',studio?.renderer);
 void render({reuseCatalog:true}).then(()=>{
  recordRuntime('home-render-returned');
  requestAnimationFrame(()=>recordRuntime('home-animation-frame'));
  for(const delay of [1000,3000,8000])setTimeout(()=>recordRuntime('post-exit-alive',null,'delay='+delay+' visible='+document.visibilityState+' home='+!!document.querySelector('.welcome-screen')),delay);
 }).catch(error=>{
  recordRuntimeError('home-render-error',error);
  console.error('CHIDO home render failed',error);
  $('#app').innerHTML='<section class="page"><h1>چیدو</h1><p>نمای اصلی بارگذاری نشد.</p><button type="button" id="retryChidoHome">بازکردن صفحه اصلی</button></section>';
  $('#retryChidoHome').onclick=()=>render();
 });
}
$('#chidoMenuHome').onclick=async()=>{
 if(demoMode)return;
 recordRuntime('menu-home-click',studio?.renderer,'busy='+homeExitBusy+' session='+!!studio?.session);
 if(homeExitBusy)return;
 if(!studio?.session){
  if(activeLiveSession)void endLiveShare(true);studio?.leaveVirtual();unmountVirtualViewport();homeExitRequested=true;finishChidoHomeExit();return;
 }
 homeExitRequested=true;homeExitBusy=true;
 studio.exitToHome=true;
 try{persistDraft();sceneMemory=studio.exportState();}catch(error){console.warn('Snapshot on AR exit',error);}
 closeChidoMenu();
 const running=studio.session;
 $('#chidoMenuHome').disabled=true;
 try{recordRuntime('session-end-call',studio.renderer);await endXRSession(running);recordRuntime('session-end-resolved',studio?.renderer);}
 catch(error){
  recordRuntimeError('session-end-rejected',error);
  console.warn('XR exit request',error);
  if(studio?.session===running&&!studio.renderer.xr.isPresenting)studio.endSession();
  if(studio?.sessionEndTimer!=null)return;
  if(studio?.session===running){
   studio.exitToHome=false;
   homeExitBusy=false;
   $('#chidoMenuHome').disabled=false;
   toast('مرورگر هنوز پایان AR را تأیید نکرده؛ می‌توانی دوباره خروج را بزنی.');
   return;
  }
 }
 // Some WebXR implementations resolve end() before dispatching the end event.
 if(!homeExitRequested)return;
 if(studio?.session!==running){finishChidoHomeExit();return;}
 homeExitFallback=setTimeout(()=>{
  homeExitFallback=null;
  if(!homeExitRequested)return;
  if(studio?.session===running&&!studio.renderer.xr.isPresenting){
   try{studio.endSession();}catch(error){console.warn('WebXR end-event recovery',error);}
  }
  if(!studio?.session)finishChidoHomeExit();
  else if(studio.sessionEndTimer==null){
   if(studio)studio.exitToHome=false;
   homeExitBusy=false;
   $('#chidoMenuHome').disabled=false;
   toast('در انتظار پایان نشست مرورگر؛ پس از پایان، صفحه اصلی باز می‌شود.');
  }
 },1400);
};$('#resetAR').onclick=async()=>{if(studio?.virtualMode){void startAR(false);return;}try{$('#whiteFloorDialog').hidden=true;closeCalibrationKeypad();$('#arArchitectureActions').hidden=true;studio?.architecture?.setMode(null);calibrationPrompted=false;await studio?.beginScan();$('#arSettings').open=false;$('#confirmFloor').hidden=false;$('#confirmFloor').disabled=true;$('#arEditControls').hidden=true;$('#arSettings').hidden=true;}catch(error){toast('اسکن دوباره اجرا نشد.');}};$('#confirmFloor').onclick=()=>{if(studio?.confirmFloor()){if(studio.roomPendingPlacement){closeCalibrationKeypad();$('#roomPlaceActions').hidden=false;}else{calibrationPrompted=true;$('#abCalibrationSheet').hidden=false;}}};$('#rescanFloor').onclick=async()=>{if(studio?.virtualMode){void startAR(false);return;}try{$('#whiteFloorDialog').hidden=true;await studio?.beginScan();$('#arSettings').open=false;}catch(error){toast('اسکن دوباره راه‌اندازی نشد؛ از AR خارج شو و دوباره وارد شو.');}};
$('#whiteFloorYes').onclick=()=>{studio?.setWhiteFloor(true);$('#whiteFloorDialog').hidden=true;};
$('#whiteFloorNo').onclick=()=>{studio?.setWhiteFloor(false);$('#whiteFloorDialog').hidden=true;};
$('#rotateAR').onclick=()=>{if(studio?.selected)studio.rotate();};$('#deleteAR').onclick=()=>studio?.remove();$('#colorAR').onclick=()=>{if(studio?.selected){const current='#'+studio.selected.material.color.getHexString();studio.color(palette[(palette.indexOf(current)+1)%palette.length]);}};$('#addAR').onclick=()=>{if(studio.items.length>=16){toast('حد آزمون این نسخه ۱۶ قطعه است.');return;}const index=Number($('#arProduct').value);if(publishedCatalogIndexes().has(index))studio.add(index);};$('#closePhoto').onclick=()=>$('#photoHelp').close();
async function updateCount(){try{$('#galleryCount').textContent=fa((await visibleGalleryPhotos()).length);}catch{$('#galleryCount').textContent='—';}}
async function showModes(){$('#modeSheet').showModal();await support();$('#modeSupport').textContent=supported?'AR در مرورگر شما در دسترس است؛ مجوز دوربین هنگام شروع پرسیده می‌شود.':'AR در این دستگاه در دسترس نیست؛ مدل ساده را امتحان کنید.';$('#chooseAR').disabled=!supported;}
$('#closeMode').onclick=()=>$('#modeSheet').close();$('#chooseSimple').onclick=()=>{$('#modeSheet').close();location.hash='studio';};$('#chooseAR').onclick=()=>{$('#modeSheet').close();location.hash='studio';toast('برای ورود به دوربین، «شروع AR» را بزنید.');};
// A discarded/suspended tablet tab can reload with a stale #studio URL.
// On a new page load, route to layouts, not to a pre-AR permission page.
if(['#studio','#entry','#spaces','#layouts'].includes(location.hash)){virtualRequested=true;history.replaceState(null,'',location.pathname+location.search+'#studio');}
if(demoMode){virtualRequested=true;history.replaceState(null,'',location.pathname+location.search+'#studio');}
window.addEventListener('hashchange',()=>{void render();window.scrollTo(0,0);});render();updateCount();


