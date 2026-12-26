import * as THREE from './vendor/three.module.js';
import { Studio } from './scene.js';
import { changeRole, roleMaterials, poseOf, movementFrom } from './demo-logic.js';

const $ = (s) => document.querySelector(s);

// Safe public procedural items from catalog-data.js (no cloud auth / private URLs).
const STARTER_LAYOUT = Object.freeze([
  { index: 7, pos: [0, 0.008, 0], rot: 0 }, // فرش مینیمال
  { index: 0, pos: [0, 0.425, -0.95], rot: 0 }, // کاناپه
  { index: 2, pos: [0, 0.2, 0.05], rot: 0 }, // میز
  { index: 1, pos: [-1.45, 0.425, 0.1], rot: Math.PI / 2.2 }, // تک‌نفره
  { index: 6, pos: [1.45, 0.775, -0.9], rot: 0 }, // آباژور ایستاده
]);

const FABRIC_SWATCHES = Object.freeze([
  { id: 'creme', label: 'کرم روشن', hex: '#e2d7c5' },
  { id: 'sage', label: 'سبز مریم‌گلی', hex: '#9fb19e' },
  { id: 'slate', label: 'آبی خاکستری', hex: '#6d7f91' },
  { id: 'terracotta', label: 'آجری ملایم', hex: '#b87660' },
  { id: 'charcoal', label: 'ذغالی', hex: '#43464b' },
]);

const WOOD_SWATCHES = Object.freeze([
  { id: 'oak', label: 'بلوط روشن', hex: '#ae824d' },
  { id: 'walnut', label: 'گردویی', hex: '#5f3a23' },
  { id: 'ash', label: 'راش طبیعی', hex: '#cbb396' },
  { id: 'ebony', label: 'چوب تیره', hex: '#2c2722' },
]);

const TOUR_STEPS = Object.freeze([
  { num: 'مرحله ۱ از ۶', text: 'برای شروع، با لمس یا کلیک روی کاناپه آن را انتخاب کنید.', highlight: '#demoCanvas' },
  { num: 'مرحله ۲ از ۶', text: 'دکمه «پارچه» را بزنید و یک رنگ پارچه جدید انتخاب کنید.', highlight: '#toolFabric' },
  { num: 'مرحله ۳ از ۶', text: 'دکمه «چوب» را بزنید و رنگ چوب پایه‌های کاناپه را تغییر دهید.', highlight: '#toolWood' },
  { num: 'مرحله ۴ از ۶', text: 'کاناپه را با یک انگشت (یا کشیدن ماوس) جابه‌جا کنید.', highlight: '#toolMove' },
  { num: 'مرحله ۵ از ۶', text: 'کاناپه را با دو انگشت بچرخانید؛ در دسکتاپ دکمه «۳۰ درجه» را بزنید.', highlight: '#toolRotate' },
  { num: 'مرحله ۶ از ۶', text: 'دکمه «AR / اسکن» را بزنید تا چیدمان را در فضای واقعی امتحان کنید.', highlight: '#toolAr' },
]);

const state = {
  ready: false,
  gestureBase: null,
  gesturePointers: new Set(),
  gestureHadTwo: false,
  arStarting: false,
  studio: null,
  activeTool: 'select',
  tourIndex: 0,
  tourDone: false,
  tourSkipped: false,
  arSupported: null,
  arDeviceListed: null,
  toastTimer: 0,
  dragStart: null,
  movedDuringDrag: false,
  activeFabric: null,
  activeWood: null,
  sawFabricChange: false,
  sawWoodChange: false,
  sawMove: false,
  sawRotate: false,
  offerShown: false,
};

function toast(msg, ms = 2600) {
  const el = $('#demoToast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

function setHighlight(selector) {
  document.querySelectorAll('.tour-target-highlight').forEach((n) => n.classList.remove('tour-target-highlight'));
  if (!selector || selector === '#demoCanvas') return;
  const el = document.querySelector(selector);
  if(el){el.classList.add('tour-target-highlight');if(el.closest('.demo-toolbar'))el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'smooth'});}
}

function updateTourUI() {
  const card = $('#tourCard');
  const reopen = $('#tourReopenBtn');
  if (state.tourDone || state.tourSkipped) {
    card.hidden = true;
    reopen.hidden = false;
    setHighlight(null);
    return;
  }
  const step = TOUR_STEPS[state.tourIndex];
  card.hidden = false;
  reopen.hidden = true;
  $('#tourStepBadge').textContent = step.num;
  $('#tourText').textContent = step.text;
  $('#tourActions').hidden = state.tourIndex !== 5;
  setHighlight(step.highlight);
}

function advanceTour(expectedStep) {
  if (state.tourDone || state.tourSkipped || state.tourIndex !== expectedStep) return;
  if (state.tourIndex < 5) {
    state.tourIndex += 1;
    updateTourUI();
    return;
  }
  finishTour();
}

function finishTour() {
  state.tourDone = true;
  updateTourUI();
  toast('آفرین! حالا می‌توانید آزادانه چیدمان را امتحان کنید.');
  // The user can continue freely; never open an automatic sales dialog.
}

function restartTour() {
  state.ready=false;
  state.tourIndex = 0;
  state.gestureBase = null;
  state.gesturePointers.clear();
  state.studio?.unlockItem?.();
  state.studio?.select(null);
  setTool('select');
  $('#materialPopover').hidden=true;
  state.tourDone = false;
  state.tourSkipped = false;
  state.sawFabricChange = false;
  state.sawWoodChange = false;
  state.sawMove = false;
  state.sawRotate = false;
  state.ready=true;
  updateTourUI();
}

function setTool(tool) {
  state.activeTool = tool;
  document.querySelectorAll('.tool-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
}

function findByCatalogIndex(index) {
  return state.studio?.items?.find((m) => m.userData?.index === index) || null;
}

function buildStarterScene() {
  const studio = state.studio;
  if (!studio) return;
  state.ready = false;
  studio.clear();
  for (const item of STARTER_LAYOUT) {
    const mesh = studio.add(item.index, new THREE.Vector3(...item.pos),{silentSelect:true});
    if (mesh) {
      mesh.rotation.y = item.rot;
    }
  }
  studio.select(null);
  studio.fitVirtual?.();
  state.ready = true;
}

function renderSwatches() {
  const fabricRow = $('#fabricSwatches');
  const woodRow = $('#woodSwatches');
  fabricRow.replaceChildren();
  woodRow.replaceChildren();

  for (const sw of FABRIC_SWATCHES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn' + (state.studio?.selected?.userData?.demoSwatches?.fabric === sw.hex ? ' active' : '');
    btn.innerHTML = `<span class="swatch-dot" style="background:${sw.hex}"></span>${sw.label}`;
    btn.onclick = () => applyFabric(sw);
    fabricRow.append(btn);
  }

  for (const sw of WOOD_SWATCHES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn' + (state.studio?.selected?.userData?.demoSwatches?.wood === sw.hex ? ' active' : '');
    btn.innerHTML = `<span class="swatch-dot" style="background:${sw.hex}"></span>${sw.label}`;
    btn.onclick = () => applyWood(sw);
    woodRow.append(btn);
  }
}

function openMaterialPopover(mode) {
  const selected=state.studio?.selected;
  if(!roleMaterials(selected,mode).length){toast(mode==='wood'?'یک مبل یا میز دارای چوب را انتخاب کنید.':'ابتدا یک کاناپه یا صندلی پارچه‌ای انتخاب کنید.');return;}
  const pop = $('#materialPopover');
  $('#materialPopoverTitle').textContent = mode === 'wood' ? 'تغییر رنگ چوب' : 'تغییر پارچه';
  $('#fabricSection').hidden = mode === 'wood';
  $('#woodSection').hidden = mode === 'fabric';
  $('#materialHint').textContent = mode === 'wood'
    ? 'فقط قسمت چوبی قطعه انتخاب‌شده تغییر می‌کند.'
    : 'فقط پارچه قطعه انتخاب‌شده تغییر می‌کند.';
  renderSwatches();
  pop.hidden = false;
}

function applyFabric(sw) {
  const studio=state.studio,target=studio?.selected;
  if(!roleMaterials(target,'fabric').length){toast('ابتدا کاناپه یا صندلی پارچه‌ای را انتخاب کنید.');return;}
  if(!changeRole(target,'fabric',sw.hex)){toast('یک پارچه متفاوت انتخاب کنید.');return;}
  studio.changed?.();renderSwatches();toast(`پارچه به «${sw.label}» تغییر کرد.`);
  if(state.tourIndex===1){$('#materialPopover').hidden=true;advanceTour(1);}
}
function applyWood(sw) {
  const studio=state.studio,target=studio?.selected;
  if(!roleMaterials(target,'wood').length){toast('ابتدا یک مبل دارای چوب یا میز را انتخاب کنید.');return;}
  if(!changeRole(target,'wood',sw.hex)){toast('یک رنگ چوب متفاوت انتخاب کنید.');return;}
  studio.changed?.();renderSwatches();toast(`چوب به «${sw.label}» تغییر کرد.`);
  if(state.tourIndex===2){$('#materialPopover').hidden=true;advanceTour(2);}
}
function rotateSelected(deg=30) {
  const studio=state.studio,target=studio?.selected;
  if(!target){toast('ابتدا یک مبل انتخاب کنید.');return;}
  const before=poseOf(target);
  studio.rotate(THREE.MathUtils.radToDeg(target.rotation.y)+deg);
  if(movementFrom(before,poseOf(target)).angle<0.02){toast('فضای کافی برای چرخش نیست.');return;}
  toast('چرخش انجام شد.');
  if(state.tourIndex===4) advanceTour(4);
}
function guideFromGesture() {
  const studio=state.studio;
  if(!state.ready||state.tourDone||state.tourSkipped)return;
  const after=poseOf(studio?.selected);
  const delta=movementFrom(state.gestureBase,after);
  if(state.tourIndex===3&&!state.gestureHadTwo&&delta.distance>=.06){advanceTour(3);}
  else if(state.tourIndex===4&&state.gestureHadTwo&&delta.angle>=THREE.MathUtils.degToRad(5)){advanceTour(4);}
}
async function detectArSupport() {
  const pill = $('#arStatusPill');
  let xrSupported = false;
  try {
    if (navigator.xr?.isSessionSupported) {
      xrSupported = await navigator.xr.isSessionSupported('immersive-ar');
    }
  } catch {
    xrSupported = false;
  }

  let listedDevice = null;
  try {
    const res = await fetch('./website/arcore-devices.json', { cache: 'force-cache' });
    if (res.ok) {
      const data = await res.json();
      const ua = (navigator.userAgent || '').toLowerCase();
      let modelHint = '';
      if (navigator.userAgentData?.getHighEntropyValues) {
        try {
          const vals = await navigator.userAgentData.getHighEntropyValues(['model']);
          modelHint = (vals.model || '').toLowerCase();
        } catch {}
      }
      const haystack = `${modelHint} ${ua}`;
      if (Array.isArray(data?.devices) && modelHint) {
        listedDevice = data.devices.some((d) => {
          const n = (d.name || '').toLowerCase();
          return n.length > 3 && haystack.includes(n);
        });
      }
    }
  } catch {}

  state.arSupported = xrSupported;
  state.arDeviceListed = listedDevice;

  if (xrSupported) {
    pill.textContent = 'سازگار با AR';
    pill.classList.add('supported');
    $('#arPlayNote').hidden = false;
  } else {
    pill.textContent = 'نمای سه‌بعدی فعال';
    pill.classList.remove('supported');
    $('#arPlayNote').hidden = listedDevice !== true;
  }
  updateTourUI();
}

function showArInfo(message) {
  $('#arInfoText').textContent = message;
  const dialog = $('#arInfoDialog');
  if (dialog && typeof dialog.showModal === 'function' && !dialog.open) {
    dialog.showModal();
  }
}

async function handleArClick() {
  const studio=state.studio;
  if(state.arStarting||studio?.session)return;
  if(!state.arSupported||typeof studio?.startAR!=='function'){
    showArInfo('این گوشی یا مرورگر از AR وب پشتیبانی نمی‌کند؛ می‌توانید در نمای سه‌بعدی ادامه دهید.');
    return;
  }
  state.arStarting=true;
  $('#overlay').hidden=false;
  $('#arDemoStatus').textContent='دوربین را آرام رو به کف بگیرید.';
  $('#arConfirmFloor').disabled=true;$('#arConfirmFloor').hidden=false;
  state.studio.unlockItem?.();
  try {
    const result=await studio.startAR(msg=>{$('#arDemoStatus').textContent=msg;},()=>{},false,{});
    if(result?.ended||!studio.session){$('#overlay').hidden=true;studio.enterVirtual();return;}
  }catch{
    $('#overlay').hidden=true;
    if(!studio.session)studio.enterVirtual();
    showArInfo('اجازهٔ دوربین یا شروع AR داده نشد. نمای سه‌بعدی همچنان در دسترس است.');
  }finally{state.arStarting=false;}
}
function wireEvents() {
  const canvas = $('#demoCanvas');

  canvas.addEventListener('pointerdown', e=>{
    if(!state.gesturePointers.size){
      state.gestureBase=poseOf(state.studio?.selected);
      state.gestureHadTwo=false;
    }
    state.gesturePointers.add(e.pointerId);
    if(state.gesturePointers.size>1)state.gestureHadTwo=true;
  });
  const endGesture=e=>{
    state.gesturePointers.delete(e.pointerId);
    if(!state.gesturePointers.size){
      guideFromGesture();state.gestureBase=null;state.gestureHadTwo=false;
    }
  };
  canvas.addEventListener('pointerup',endGesture);
  canvas.addEventListener('lostpointercapture',endGesture);
  canvas.addEventListener('pointercancel',()=>{state.gesturePointers.clear();state.gestureBase=null;state.gestureHadTwo=false;});
  $('#toolSelect').onclick = () => {
    setTool('select');
    state.studio?.unlockItem?.();
    $('#materialPopover').hidden = true;
  };
  $('#toolFabric').onclick = () => {
    setTool('fabric');
    openMaterialPopover('fabric');
  };
  $('#toolWood').onclick = () => {
    setTool('wood');
    openMaterialPopover('wood');
  };
  $('#toolMove').onclick = () => {
    setTool('move');
    $('#materialPopover').hidden = true;
    if(!state.studio?.selected){toast('ابتدا مبل را انتخاب کنید.');return;}
    state.studio.lockItem?.(state.studio.selected);
    toast('کاناپه را با یک انگشت یا ماوس بکشید.');
  };
  $('#toolRotate').onclick = () => {
    setTool('rotate');
    $('#materialPopover').hidden = true;
    if(!state.studio?.selected){toast('ابتدا مبل را انتخاب کنید.');return;}
    state.studio.lockItem?.(state.studio.selected);
    if(!matchMedia('(pointer: coarse)').matches)rotateSelected(30);else toast('با دو انگشت روی صحنه مبل را بچرخانید.');
  };
  $('#toolView').onclick = () => {
    setTool('view');
    $('#materialPopover').hidden = true;
    state.studio?.unlockItem?.();
    state.studio?.resetVirtualView?.();
    state.studio?.fitVirtual?.();
    toast('نمای سه‌بعدی تنظیم شد.');
  };
  $('#toolAr').onclick = () => {
    $('#materialPopover').hidden = true;
    void handleArClick();
  };

  $('#closeMaterialPopover').onclick = () => { $('#materialPopover').hidden = true; };
  $('#resetSceneBtn').onclick = () => {
    state.activeFabric = null;
    state.activeWood = null;
    $('#materialPopover').hidden = true;
    buildStarterScene();restartTour();
    toast('صحنه به حالت اولیه بازنشانی شد.');
  };

  $('#arStatusPill').onclick = () => {
    if (state.arSupported) {
      showArInfo('دستگاه شما از واقعیت افزوده (AR) پشتیبانی می‌کند. برای قرار دادن مبلمان در فضای واقعی روی «AR / اسکن» بزنید.');
    } else {
      showArInfo('نمای سه‌بعدی تعاملی به‌طور کامل روی این دستگاه فعال است. برای تجربه AR می‌توانید از یک گوشی سازگار استفاده کنید.');
    }
  };

  $('#tourSkipBtn').onclick = () => { state.tourSkipped = true; updateTourUI(); };
  $('#tourRestartBtn').onclick = restartTour;
  $('#tourReopenBtn').onclick = restartTour;
  $('#tourContinueBtn').onclick=()=>{if(state.tourIndex===5)finishTour();};
  $('#arConfirmFloor').onclick=()=>{if(state.studio?.confirmFloor()){if(state.tourIndex===5)finishTour();$('#arDemoStatus').textContent='مبلمان را در محیط واقعی ببینید.';}};
  $('#arExitBtn').onclick=()=>{if(state.studio?.session)void state.studio.session.end().catch(()=>{});};
  $('#arInfoDialog').addEventListener('close',()=>{if(state.tourIndex===5)finishTour();});

  $('#termsBtn').onclick = () => $('#termsDialog').showModal();
  $('#offerBtn').onclick = () => $('#offerDialog').showModal();
  $('#demoReloadBtn').onclick = () => location.reload();

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.onclick = () => btn.closest('dialog')?.close();
  });

  window.addEventListener('resize', () => state.studio?.resize?.());
  window.addEventListener('beforeunload', () => state.studio?.destroy?.());
}

async function boot() {
  try {
    const host = $('#demoCanvas');
    const studio = new Studio(host, () => {
      if (state.ready && state.tourIndex === 0 && studio.selected?.userData?.index === 0 && studio.points.size>0) {
        advanceTour(0);
      }
    });
    state.studio = studio;
    studio.onEnd=()=>{studio.enterVirtual();$('#overlay').hidden=true;};
    studio.onFrame=()=>{if(studio.session){$('#arConfirmFloor').hidden=studio.placed;$('#arConfirmFloor').disabled=!studio.scanner?.ready||studio.placed;}};
    await studio.enterVirtual?.();
    buildStarterScene();
    wireEvents();
    updateTourUI();
    $('#demoLoading').hidden = true;
    void detectArSupport();
  } catch (error) {
    $('#demoLoading').hidden = true;
    $('#demoError').hidden = false;
    $('#demoErrorText').textContent = error?.message || 'لطفاً صفحه را دوباره بارگذاری کنید.';
  }
}

void boot();
