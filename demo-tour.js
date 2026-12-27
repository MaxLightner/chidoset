const androidDevice=()=>navigator.userAgentData?.platform==='Android'||/Android/i.test(navigator.userAgent||'');
const mobileDevice=()=>androidDevice()||/iPhone|iPad|iPod/i.test(navigator.userAgent||'')||navigator.userAgentData?.mobile===true;
const normalizeModel=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/\+/g,' plus ').replace(/[^a-z0-9]+/g,' ').trim();
async function detectDemoAR(){
 let ready=false;
 try{ready=!!(navigator.xr&&await navigator.xr.isSessionSupported('immersive-ar'));}catch{}
 const android=androidDevice();
 if(ready||!android)return {ready,android,known:false};
 let model='';
 try{model=(await navigator.userAgentData?.getHighEntropyValues?.(['model']))?.model||'';}catch{}
 if(!model||model==='K'){model=(navigator.userAgent||'').match(/Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]+)?[;)]/i)?.[1]?.trim()||'';}
 if(!model||model==='K'||/^(wv|linux|[a-z]{2}-[a-z]{2})$/i.test(model))return {ready,android,known:false};
 try{
  const r=await fetch(new URL('./website/arcore-devices.json',import.meta.url),{cache:'default'});if(!r.ok)throw Error('device list');
  const rows=(await r.json()).devices||[],q=normalizeModel(model);
  const match=rows.some(d=>[d.name,d.brand+' '+d.name,...(d.aliases||[]),...(String(d.name).match(/\(([^)]+)\)/g)||[]).map(x=>x.slice(1,-1))].some(x=>normalizeModel(x)===q));
  return {ready,android,known:match,model};
 }catch{return {ready,android,known:false,model};}
}
export function mountDemoTour(getStudio){
 if(document.querySelector('#demoTerms'))return;
 const css=document.createElement('style');css.textContent=`
 body.chido-public-demo #overlay:not(.cad-active):not(.photography) .ar-top #resetAR{display:inline-flex!important;visibility:visible!important;pointer-events:auto!important;touch-action:manipulation!important;align-items:center;justify-content:center;flex:0 0 auto!important;white-space:nowrap}
 body.chido-public-demo #overlay:not(.cad-active):not(.photography) .ar-top #openPlanAR,body.chido-public-demo #overlay .ar-top #openPlanAR,body.chido-public-demo #overlay #chidoMenuDesign{display:none!important;visibility:hidden!important;pointer-events:none!important}
 body.chido-public-demo #liveApprovalCard,body.chido-public-demo #liveConnectionStatus,body.chido-public-demo #chidoMenuHome,body.chido-public-demo #arShareSession,body.chido-public-demo #appSignOut,body.chido-public-demo #companyLink,body.chido-public-demo >header .brand,body.chido-public-demo >header nav a[href="website/"]{display:none!important}
 #demoTerms{pointer-events:auto;position:fixed;top:calc(62px + env(safe-area-inset-top));left:12px;z-index:6000;padding:8px 13px;border:1px solid #9ca99e;border-radius:9px;background:#f5f2eb;color:#294b3b;font:inherit;cursor:pointer}
 #demoTour{position:fixed;inset:0;pointer-events:none;z-index:6100;direction:rtl}
 #demoTour[hidden],#demoTour [hidden]{display:none!important}
 #demoTourCard{position:absolute;max-width:min(280px,calc(100vw - 24px));padding:13px 15px;background:#fffdf6;color:#203b32;border:1px solid #466859;border-radius:12px;box-shadow:0 8px 26px #0003;font-size:16px;line-height:1.6;pointer-events:none}
 #demoTourCard p{margin:0 0 6px}#demoTourCard a{display:inline-block;pointer-events:auto;color:#284f3e;text-decoration:underline;font-size:14px;margin:0 0 5px}#demoTourCard a[hidden]{display:none!important}#demoTourCard button{font:inherit;font-size:13px;background:none;border:0;padding:4px 0;color:#53665c;pointer-events:auto;cursor:pointer}
 #demoTourArrow{position:absolute;height:3px;background:#e27e2d;transform-origin:0 50%;border-radius:2px;box-shadow:0 0 3px #fff}
 #demoTourArrow:after{content:"";position:absolute;right:-1px;top:-5px;border-left:10px solid #e27e2d;border-top:6px solid transparent;border-bottom:6px solid transparent}
 #demoTourTarget{position:absolute;width:30px;height:30px;border:2px solid #e27e2d;box-shadow:0 0 0 3px #fff8;border-radius:50%;transform:translate(-50%,-50%)}
 #demoTermsBackdrop{position:fixed;inset:0;z-index:11000;display:grid;place-items:center;padding:12px;background:#17221c66;pointer-events:auto!important;touch-action:pan-y;overscroll-behavior:contain}
 #demoTermsBackdrop[hidden]{display:none!important}
 #demoTermsDialog{direction:rtl;display:flex;flex-direction:column;width:min(540px,100%);max-height:min(80dvh,calc(100dvh - 24px));border:1px solid #b8c4ba;border-radius:14px;background:#fffdf7;color:#263e35;padding:0;box-shadow:0 18px 65px #0005;overflow:hidden;pointer-events:auto!important;touch-action:pan-y}
 #demoTermsDialog .demoTermsHead{display:flex;align-items:center;justify-content:space-between;flex:0 0 auto;gap:10px;padding:12px 16px;border-bottom:1px solid #d6dfd6}
 #demoTermsDialog h2{font-size:19px;margin:0}
 #demoTermsDialog .demoTermsText{padding:15px 20px;min-height:0;flex:1 1 auto;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;touch-action:pan-y!important;-webkit-overflow-scrolling:touch;font-size:16px;line-height:1.9;pointer-events:auto}
 #demoTermsDialog .demoTermsHead button{font-size:24px;min-width:44px;min-height:44px;padding:0;background:transparent;border:1px solid #d6dfd6;border-radius:9px;color:inherit;cursor:pointer;pointer-events:auto!important;touch-action:manipulation}
 @media(max-width:600px){#demoTerms{top:calc(94px + env(safe-area-inset-top));font-size:14px;padding:6px 9px}}
 `;document.head.append(css);
 const terms=document.createElement('button');terms.id='demoTerms';terms.type='button';terms.textContent='شرایط استفاده';
 const backdrop=document.createElement('div');backdrop.id='demoTermsBackdrop';backdrop.hidden=true;
 const dialog=document.createElement('section');dialog.id='demoTermsDialog';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','demoTermsTitle');dialog.innerHTML='<div class="demoTermsHead"><h2 id="demoTermsTitle">شرایط استفاده از نسخه دمو چیدو</h2><button type="button" aria-label="بستن">×</button></div><div class="demoTermsText" tabindex="0"><p>این نسخه برای آشنایی با امکانات چیدو و بررسی مدل‌های سه‌بعدی مبلمان ارائه شده است.</p><p>نمایش مدل‌ها، رنگ و بافت پارچه و چیدمان، شبیه‌سازی است. رنگ و ابعاد واقعی محصول را پیش از خرید با فروشنده بررسی کنید.</p><p>اطلاعات و مدل‌های سه‌بعدی صرفاً برای آزمایش امکانات برنامه در اختیار شما قرار گرفته‌اند. بازنشر یا استفاده تجاری بدون اجازه صاحب اثر مجاز نیست.</p><p>استفاده از قابلیت واقعیت افزوده و دوربین به اجازه شما و سازگاری دستگاه بستگی دارد.</p><p>نسخه نمایشی سفارش یا خرید ثبت نمی‌کند و تغییرات آن در کتابخانه اصلی مبلمان ذخیره نمی‌شود.</p></div>';
 backdrop.append(dialog);
 const closeTermsButton=dialog.querySelector('button'),termsText=dialog.querySelector('.demoTermsText');
 terms.setAttribute('aria-controls','demoTermsDialog');terms.setAttribute('aria-expanded','false');
 function closeTerms(){backdrop.hidden=true;terms.setAttribute('aria-expanded','false');if(!terms.hidden)terms.focus({preventScroll:true});}
 closeTermsButton.onclick=closeTerms;
 backdrop.addEventListener('click',e=>{e.stopPropagation();if(e.target===backdrop)closeTerms();});
 for(const type of ['pointerdown','pointermove','pointerup','pointercancel','touchstart','touchmove','touchend','wheel'])backdrop.addEventListener(type,e=>e.stopPropagation(),{passive:true});
 backdrop.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeTerms();}else if(e.key==='Tab'){e.preventDefault();(document.activeElement===closeTermsButton?termsText:closeTermsButton).focus({preventScroll:true});}});
 const host=document.createElement('div');host.id='demoTour';host.innerHTML='<div id="demoTourArrow"></div><div id="demoTourTarget"></div><div id="demoTourCard" role="status" aria-live="polite"><p></p><a id="demoARInstall" href="https://play.google.com/store/apps/details?id=com.google.ar.core" target="_blank" rel="noopener" hidden>نصب یا به‌روزرسانی سرویس AR از گوگل‌پلی</a><a id="demoARList" href="https://developers.google.com/ar/devices" target="_blank" rel="noopener" hidden>فهرست گوشی‌های سازگار</a><div><button type="button">رد کردن راهنما</button></div></div>';
 const overlay=document.querySelector('#overlay');(overlay||document.body).append(terms,host,backdrop);
 const planButton=document.querySelector('#openPlanAR'),planMenu=document.querySelector('#chidoMenuDesign');if(planButton)planButton.hidden=true;if(planMenu)planMenu.hidden=true;
 const scanButton=document.querySelector('#resetAR');
 const card=host.querySelector('#demoTourCard'),label=card.querySelector('p'),arrow=host.querySelector('#demoTourArrow'),ring=host.querySelector('#demoTourTarget');
 let step=0,target=null,materialBefore='',rotationBefore=0,done=false,scanGuide=false,scanWasActive=false,arFailure=false,ar={ready:false,android:androidDevice(),known:false};
 const install=host.querySelector('#demoARInstall'),deviceList=host.querySelector('#demoARList');
 let probe=0;const recheck=()=>{const id=++probe;void detectDemoAR().then(result=>{if(id===probe)ar=result;});};recheck();window.addEventListener('focus',recheck);document.addEventListener('visibilitychange',()=>{if(!document.hidden)recheck();});
 const visible=e=>e&&!e.hidden&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
 const point=e=>{if(!visible(e))return null;const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};};
 const fabricButton=()=>[...document.querySelectorAll('#quickMaterialButtons button')].find(b=>b.title.includes('پارچه'));
 const snapshot=m=>JSON.stringify(m?.userData.materialSlotStyles||{});
 function modelPoint(s,m){
  if(!m||!s?.camera)return null;
  const p=m.position.clone();p.set(0,0,0);m.getWorldPosition(p);p.project(s.camera);
  const r=s.renderer.domElement.getBoundingClientRect();return {x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2};
 }
 function skip(){step=step<5?5:6;host.hidden=false;}
 card.querySelector('button').onclick=()=>{if(scanGuide){scanGuide=false;host.hidden=true;return;}if(step===6){done=true;host.hidden=true;}else skip();};
 terms.onclick=()=>{done=true;host.hidden=true;backdrop.hidden=false;terms.setAttribute('aria-expanded','true');termsText.scrollTop=0;closeTermsButton.focus({preventScroll:true});};
 const add=document.querySelector('#arAddTool');add?.addEventListener('click',()=>{if(step===4)step=5;});
 let lastUpdate=0;
 function update(now){
  requestAnimationFrame(update);if(now-lastUpdate<85)return;lastUpdate=now;
  if(!backdrop.hidden){host.hidden=true;return;}
  const s=getStudio(),scanning=!!s?.session||(!s?.virtualMode&&visible(document.querySelector('#scanReadiness')));
  if(scanning&&!scanWasActive){scanGuide=true;arFailure=false;}
  if(!scanning&&scanWasActive){scanGuide=false;if(step===5&&!arFailure)step=6;}
  scanWasActive=scanning;
  terms.hidden=!s?.interactive||!s?.placed&&scanning;
  install.hidden=true;deviceList.hidden=true;
  if(!visible(overlay)||!s){host.hidden=true;return;}
  let p,copy;
  if(scanning){
   if(!scanGuide){if(s.placed&&step===6&&!done){p=point(terms);copy='شرایط استفاده از نسخه دمو را اینجا بخوانید.';}else{host.hidden=true;return;}}
   if(scanGuide){const confirm=document.querySelector('#confirmFloor'),calibration=document.querySelector('#abCalibrationSheet'),place=document.querySelector('#placeDesignedRoom');
   if(visible(confirm)&&!confirm.disabled){p=point(confirm);copy='کف شناسایی شد. اینجا بزنید تا مبلمان در فضای واقعی قرار بگیرد.';}
   else if(visible(confirm)){p=point(document.querySelector('#scanStage'))||point(confirm);copy='دوربین گوشی را به سمت کف بگیرید و آرام به چپ و راست حرکت دهید تا کف شناسایی شود.';}
   else if(visible(calibration)){p=point(document.querySelector('#abCalibrationClose'));copy='برای تجربه دمو می‌توانید تنظیم مقیاس را ببندید؛ در صورت نیاز مقیاس A و B را تنظیم کنید.';}
   else if(visible(place)){p=point(place);copy='اینجا بزنید تا اتاق و مبلمان در محیط قرار بگیرند.';}
   else if(s.placed){scanGuide=false;step=6;done=false;p=point(terms);copy='شرایط استفاده از نسخه دمو را اینجا بخوانید.';}}
  }else{
   if(done||!s.virtualMode||!s.interactive||visible(document.querySelector('#arToolSheet'))&&step<6){host.hidden=true;return;}
   if(!target||!s.items.includes(target)){target=s.items.find(m=>m.userData.index===2021)||s.items.find(m=>m.userData.imported&&m.userData.modelLoaded);}
   if(step===0&&target&&s.selected===target){step=1;}
   if(step===1&&s.selected&&visible(document.querySelector('#arMaterialRail'))){target=s.selected;materialBefore=snapshot(target);step=2;}
   if(step===2&&snapshot(target)!==materialBefore){step=3;rotationBefore=target.rotation.y;}
   if(step===3&&target&&Math.abs(target.rotation.y-rotationBefore)>.001)step=4;
   if(step===0){p=modelPoint(s,target);copy='این مبل را لمس یا کلیک کنید تا انتخاب شود.';if(target?.userData.imported&&!target.userData.modelLoaded)p=null;}
   else if(step===1){p=point(fabricButton());copy='از اینجا پارچه مبل را تغییر دهید.';if(!p&&s.selected!==target)step=0;}
   else if(step===2){p=point(document.querySelector('#arMaterialRail .chido-kalite-strip'));copy='روی یکی از رنگ‌ها بزنید یا نوار رنگ را بکشید.';}
   else if(step===3){p=point(document.querySelector('#quickRotate'));copy='با این ابزار مبل را بچرخانید.';}
   else if(step===4){p=point(add);copy='با این دکمه می‌توانید مدل یا ست جدید اضافه کنید.';}
   else if(step===5){
    p=point(scanButton);
    if(ar.ready)copy=arFailure?'واقعیت افزوده در این گوشی قابل اجراست، اما شروع آن ناموفق بود. مجوز دوربین و مرورگر Chrome را بررسی کنید و دوباره اسکن کف را بزنید.':'برای دیدن مبلمان در خانه، روی اسکن کف بزنید و اجازه دسترسی به دوربین را بدهید.';
    else if(ar.android&&ar.known){copy='گوشی شما در فهرست سازگار گوگل است. اگر AR باز نمی‌شود، سرویس AR را نصب یا به‌روزرسانی کنید، با Chrome به دمو برگردید و اسکن کف را بزنید.';install.hidden=false;}
    else if(ar.android){copy='برای تجربه واقعیت افزوده، سازگاری گوشی را بررسی کنید. در دستگاه سازگار، سرویس AR را از گوگل‌پلی بگیرید و دمو را با Chrome باز کنید.';install.hidden=false;deviceList.hidden=false;}
    else if(arFailure){copy='واقعیت افزوده در این مرورگر فعال نشد. می‌توانید چیدمان سه‌بعدی را ادامه دهید.';}
    else copy='با دکمه اسکن کف، در گوشی سازگار با AR می‌توانید مبلمان را در محیط واقعی ببینید. در این مرورگر می‌توانید بدون AR ادامه دهید.';
   }else{p=point(terms);copy='شرایط استفاده از نسخه دمو را اینجا بخوانید.';}
  }
  if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)){host.hidden=true;return;}
  host.hidden=false;if(label.textContent!==copy)label.textContent=copy;
  card.querySelector('button').textContent=scanning&&scanGuide?'رد کردن راهنمای اسکن':step===6?'بستن راهنما':step===5?'ادامه بدون AR':'رد کردن راهنما';
  const x=Math.max(16,Math.min(innerWidth-16,p.x)),y=Math.max(16,Math.min(innerHeight-16,p.y));
  ring.style.left=x+'px';ring.style.top=y+'px';
  const w=card.offsetWidth,h=card.offsetHeight;
  let left=Math.max(12,Math.min(innerWidth-w-12,x-w/2)),top=y+h+70<innerHeight?y+52:y-h-52;
  top=Math.max(10,Math.min(innerHeight-h-10,top));card.style.left=left+'px';card.style.top=top+'px';
  const startX=left+w/2,startY=top>y?top:top+h,dx=x-startX,dy=y-startY;
  arrow.style.left=startX+'px';arrow.style.top=startY+'px';arrow.style.width=Math.max(0,Math.hypot(dx,dy)-14)+'px';arrow.style.transform='rotate('+Math.atan2(dy,dx)+'rad)';
 }
 requestAnimationFrame(update);
 return {arFailed(error){arFailure=true;step=5;done=false;recheck();}};
}
