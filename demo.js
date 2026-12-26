import * as THREE from './vendor/three.module.js';
import { Studio } from './scene.js';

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
  { num: 'مرحله ۳ از ۶', text: 'دکمه «چوب» را بزنید و رنگ چوب میز یا مبلمان را تغییر دهید.', highlight: '#toolWood' },
  { num: 'مرحله ۴ از ۶', text: 'کاناپه را با یک انگشت (یا کشیدن ماوس) جابه‌جا کنید.', highlight: '#toolMove' },
  { num: 'مرحله ۵ از ۶', text: 'کاناپه را با دو انگشت (یا دکمه چرخش در دسکتاپ) بچرخانید.', highlight: '#toolRotate' },
  { num: 'مرحله ۶ از ۶', text: 'دکمه «AR / اسکن» را بزنید تا چیدمان را در فضای واقعی امتحان کنید.', highlight: '#toolAr' },
]);

const state = {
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
  if (el) el.classList.add('tour-target-highlight');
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
  $('#tourActions').hidden = state.tourIndex !== 5 || state.arSupported === true;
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
  if (!state.offerShown) {
    state.offerShown = true;
    const dialog = $('#offerDialog');
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) {
      setTimeout(() => { if (!dialog.open) dialog.showModal(); }, 450);
    }
  }
}

function restartTour() {
  state.tourIndex = 0;
  state.tourDone = false;
  state.tourSkipped = false;
  state.sawFabricChange = false;
  state.sawWoodChange = false;
  state.sawMove = false;
  state.sawRotate = false;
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
  studio.clear();
  for (const item of STARTER_LAYOUT) {
    const mesh = studio.add(item.index, new THREE.Vector3(...item.pos));
    if (mesh) {
      mesh.rotation.y = item.rot;
    }
  }
  studio.select(null);
  studio.fitVirtual?.();
}

function renderSwatches() {
  const fabricRow = $('#fabricSwatches');
  const woodRow = $('#woodSwatches');
  fabricRow.replaceChildren();
  woodRow.replaceChildren();

  for (const sw of FABRIC_SWATCHES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn' + (state.activeFabric === sw.id ? ' active' : '');
    btn.innerHTML = `<span class="swatch-dot" style="background:${sw.hex}"></span>${sw.label}`;
    btn.onclick = () => applyFabric(sw);
    fabricRow.append(btn);
  }

  for (const sw of WOOD_SWATCHES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn' + (state.activeWood === sw.id ? ' active' : '');
    btn.innerHTML = `<span class="swatch-dot" style="background:${sw.hex}"></span>${sw.label}`;
    btn.onclick = () => applyWood(sw);
    woodRow.append(btn);
  }
}

function openMaterialPopover(mode) {
  const pop = $('#materialPopover');
  $('#materialPopoverTitle').textContent = mode === 'wood' ? 'تغییر رنگ چوب' : 'تغییر پارچه';
  $('#fabricSection').hidden = mode === 'wood';
  $('#woodSection').hidden = mode === 'fabric';
  $('#materialHint').textContent = mode === 'wood'
    ? 'اگر قطعه‌ای انتخاب نشده باشد، روی میز نمونه اعمال می‌شود.'
    : 'اگر قطعه‌ای انتخاب نشده باشد، روی کاناپه نمونه اعمال می‌شود.';
  renderSwatches();
  pop.hidden = false;
}

function applyFabric(sw) {
  const studio = state.studio;
  if (!studio) return;
  const target = studio.selected || findByCatalogIndex(0);
  if (!target) {
    toast('لطفاً ابتدا کاناپه را انتخاب کنید.');
    return;
  }
  studio.select(target);
  studio.tintItem(target, sw.hex);
  studio.changed?.();
  state.activeFabric = sw.id;
  state.sawFabricChange = true;
  renderSwatches();
  toast(`رنگ پارچه به «${sw.label}» تغییر کرد.`);
  if (state.tourIndex === 1) advanceTour(1);
}

function applyWood(sw) {
  const studio = state.studio;
  if (!studio) return;
  const target = studio.selected?.userData?.index === 2
    ? studio.selected
    : (findByCatalogIndex(2) || studio.selected);
  if (!target) {
    toast('لطفاً یک قطعه دارای چوب (مثل میز) را انتخاب کنید.');
    return;
  }
  studio.select(target);
  studio.tintItem(target, sw.hex);
  studio.changed?.();
  state.activeWood = sw.id;
  state.sawWoodChange = true;
  renderSwatches();
  toast(`رنگ چوب به «${sw.label}» تغییر کرد.`);
  if (state.tourIndex === 2) advanceTour(2);
}

function rotateSelected(deg = 30) {
  const studio = state.studio;
  if (!studio) return;
  const target = studio.selected || findByCatalogIndex(0);
  if (!target) return;
  studio.select(target);
  studio.rotate(deg);
  state.sawRotate = true;
  toast('چرخش انجام شد. روی گوشی می‌توانید با دو انگشت هم بچرخانید.');
  if (state.tourIndex === 4) advanceTour(4);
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
  if (!state.arSupported || typeof state.studio?.startAR !== 'function') {
    showArInfo('این دستگاه یا مرورگر در حال حاضر از AR وب پشتیبانی نمی‌کند. نمای سه‌بعدی کامل بدون هیچ خطایی فعال است.');
    if (state.tourIndex === 5) finishTour();
    return;
  }
  try {
    await state.studio.startAR(
      (msg) => toast(msg),
      (msg) => toast(msg),
      false,
      {}
    );
    if (state.tourIndex === 5) finishTour();
  } catch {
    showArInfo('دسترسی به دوربین یا AR مجاز نشد. می‌توانید بدون خطا در نمای سه‌بعدی ادامه دهید.');
    if (state.tourIndex === 5) finishTour();
  }
}

function wireEvents() {
  const canvas = $('#demoCanvas');

  canvas.addEventListener('pointerdown', (e) => {
    state.dragStart = { x: e.clientX, y: e.clientY, selectedAtDown: state.studio?.selected || null };
    state.movedDuringDrag = false;
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!state.dragStart) return;
    const dist = Math.hypot(e.clientX - state.dragStart.x, e.clientY - state.dragStart.y);
    if (dist > 14) state.movedDuringDrag = true;
  });

  canvas.addEventListener('pointerup', () => {
    const moved = state.movedDuringDrag;
    state.dragStart = null;
    state.movedDuringDrag = false;
    setTimeout(() => {
      if (state.studio?.selected?.userData?.index === 0 && state.tourIndex === 0) {
        advanceTour(0);
      } else if (moved && state.studio?.selected && (state.activeTool === 'move' || state.tourIndex === 3)) {
        state.sawMove = true;
        if (state.tourIndex === 3) advanceTour(3);
      } else if (moved && state.activeTool === 'rotate' && state.tourIndex === 4) {
        state.sawRotate = true;
        advanceTour(4);
      }
    }, 60);
  });

  $('#toolSelect').onclick = () => {
    setTool('select');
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
    const sofa = state.studio?.selected || findByCatalogIndex(0);
    if (sofa) state.studio.select(sofa);
    toast('کاناپه را با یک انگشت یا ماوس بکشید.');
  };
  $('#toolRotate').onclick = () => {
    setTool('rotate');
    $('#materialPopover').hidden = true;
    rotateSelected(30);
  };
  $('#toolView').onclick = () => {
    setTool('view');
    $('#materialPopover').hidden = true;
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
    buildStarterScene();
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
  $('#tourContinueBtn').onclick = finishTour;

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
      if (state.tourIndex === 0 && studio.selected?.userData?.index === 0) {
        advanceTour(0);
      }
    });
    state.studio = studio;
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
