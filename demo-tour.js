export function mountDemoTour(getStudio){
 if(document.querySelector('#demoTerms'))return;
 const css=document.createElement('style');css.textContent=`
 body.chido-public-demo #chidoMenuHome,body.chido-public-demo #arShareSession,body.chido-public-demo #appSignOut,body.chido-public-demo #companyLink,body.chido-public-demo >header .brand,body.chido-public-demo >header nav a[href="website/"]{display:none!important}
 #demoTerms{position:fixed;top:calc(62px + env(safe-area-inset-top));left:12px;z-index:6000;padding:8px 13px;border:1px solid #9ca99e;border-radius:9px;background:#f5f2eb;color:#294b3b;font:inherit;cursor:pointer}
 #demoTour{position:fixed;inset:0;pointer-events:none;z-index:6100;direction:rtl}
 #demoTour[hidden],#demoTour [hidden]{display:none!important}
 #demoTourCard{position:absolute;max-width:min(280px,calc(100vw - 24px));padding:13px 15px;background:#fffdf6;color:#203b32;border:1px solid #466859;border-radius:12px;box-shadow:0 8px 26px #0003;font-size:16px;line-height:1.6;pointer-events:none}
 #demoTourCard p{margin:0 0 6px}#demoTourCard button{font:inherit;font-size:13px;background:none;border:0;padding:4px 0;color:#53665c;pointer-events:auto;cursor:pointer}
 #demoTourArrow{position:absolute;height:3px;background:#e27e2d;transform-origin:0 50%;border-radius:2px;box-shadow:0 0 3px #fff}
 #demoTourArrow:after{content:"";position:absolute;right:-1px;top:-5px;border-left:10px solid #e27e2d;border-top:6px solid transparent;border-bottom:6px solid transparent}
 #demoTourTarget{position:absolute;width:30px;height:30px;border:2px solid #e27e2d;box-shadow:0 0 0 3px #fff8;border-radius:50%;transform:translate(-50%,-50%)}
 #demoTermsDialog{direction:rtl;width:min(540px,calc(100vw - 30px));max-height:80dvh;border:1px solid #b8c4ba;border-radius:14px;background:#fffdf7;color:#263e35;padding:0;box-shadow:0 18px 65px #0005}
 #demoTermsDialog::backdrop{background:#17221c66}#demoTermsDialog .demoTermsHead{display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid #d6dfd6}#demoTermsDialog h2{font-size:19px;margin:0}#demoTermsDialog .demoTermsText{padding:15px 20px;max-height:55dvh;overflow:auto;font-size:16px;line-height:1.9}#demoTermsDialog .demoTermsHead button{font-size:20px;background:transparent;border:0;color:inherit;cursor:pointer}
 @media(max-width:600px){#demoTerms{top:calc(94px + env(safe-area-inset-top));font-size:14px;padding:6px 9px}}
 `;document.head.append(css);
 const terms=document.createElement('button');terms.id='demoTerms';terms.type='button';terms.textContent='شرایط استفاده';
 const dialog=document.createElement('dialog');dialog.id='demoTermsDialog';dialog.innerHTML='<div class="demoTermsHead"><h2>شرایط استفاده از نسخه دمو چیدو</h2><button type="button" aria-label="بستن">×</button></div><div class="demoTermsText"><p>این نسخه برای آشنایی با امکانات چیدو و بررسی مدل‌های سه‌بعدی مبلمان ارائه شده است.</p><p>نمایش مدل‌ها، رنگ و بافت پارچه و چیدمان، شبیه‌سازی است. رنگ و ابعاد واقعی محصول را پیش از خرید با فروشنده بررسی کنید.</p><p>اطلاعات و مدل‌های سه‌بعدی صرفاً برای آزمایش امکانات برنامه در اختیار شما قرار گرفته‌اند. بازنشر یا استفاده تجاری بدون اجازه صاحب اثر مجاز نیست.</p><p>استفاده از قابلیت واقعیت افزوده و دوربین به اجازه شما و سازگاری دستگاه بستگی دارد.</p><p>نسخه نمایشی سفارش یا خرید ثبت نمی‌کند و تغییرات آن در کتابخانه اصلی مبلمان ذخیره نمی‌شود.</p></div>';
 dialog.querySelector('button').onclick=()=>dialog.close();
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
 const host=document.createElement('div');host.id='demoTour';host.innerHTML='<div id="demoTourArrow"></div><div id="demoTourTarget"></div><div id="demoTourCard" role="status" aria-live="polite"><p></p><button type="button">رد کردن راهنما</button></div>';
 document.body.append(terms,dialog,host);
 const card=host.querySelector('#demoTourCard'),label=card.querySelector('p'),arrow=host.querySelector('#demoTourArrow'),ring=host.querySelector('#demoTourTarget');
 let step=0,target=null,materialBefore='',rotationBefore=0,done=false;
 const visible=e=>e&&!e.hidden&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
 const point=e=>{if(!visible(e))return null;const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};};
 const fabricButton=()=>[...document.querySelectorAll('#quickMaterialButtons button')].find(b=>b.title.includes('پارچه'));
 const snapshot=m=>JSON.stringify(m?.userData.materialSlotStyles||{});
 function modelPoint(s,m){
  if(!m||!s?.camera)return null;
  const p=m.position.clone();p.set(0,0,0);m.getWorldPosition(p);p.project(s.camera);
  const r=s.renderer.domElement.getBoundingClientRect();return {x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2};
 }
 function skip(){step=5;host.hidden=false;}
 card.querySelector('button').onclick=()=>{if(step===5){done=true;host.hidden=true;}else skip();};
 terms.onclick=()=>{done=true;host.hidden=true;dialog.showModal();};
 const add=document.querySelector('#arAddTool');add?.addEventListener('click',()=>{if(step===4)step=5;});
 function update(){
  if(done)return;
  requestAnimationFrame(update);
  const s=getStudio();
  if(!s?.virtualMode||!s.interactive||!visible(document.querySelector('#overlay'))||visible(document.querySelector('#arToolSheet'))&&step<5){host.hidden=true;terms.hidden=!s?.interactive;return;}
  terms.hidden=false;
  if(!target||!s.items.includes(target)){target=s.items.find(m=>m.userData.index===2021)||s.items.find(m=>m.userData.imported&&m.userData.modelLoaded);}
  if(step===0&&target&&s.selected===target){step=1;}
  if(step===1&&s.selected&&visible(document.querySelector('#arMaterialRail'))){target=s.selected;materialBefore=snapshot(target);step=2;}
  if(step===2&&snapshot(target)!==materialBefore){step=3;rotationBefore=target.rotation.y;}
  if(step===3&&target&&Math.abs(target.rotation.y-rotationBefore)>.001)step=4;
  let p,copy;
  if(step===0){p=modelPoint(s,target);copy='این مبل را لمس یا کلیک کنید تا انتخاب شود.';if(target?.userData.imported&&!target.userData.modelLoaded)p=null;}
  else if(step===1){p=point(fabricButton());copy='از اینجا پارچه مبل را تغییر دهید.';if(!p&&s.selected!==target)step=0;}
  else if(step===2){p=point(document.querySelector('#arMaterialRail .chido-kalite-strip'));copy='روی یکی از رنگ‌ها بزنید یا نوار رنگ را بکشید.';}
  else if(step===3){p=point(document.querySelector('#quickRotate'));copy='با این ابزار مبل را بچرخانید.';}
  else if(step===4){p=point(add);copy='با این دکمه می‌توانید مدل یا ست جدید اضافه کنید.';}
  else{p=point(terms);copy='شرایط استفاده از نسخه دمو را اینجا بخوانید.';}
  if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)){host.hidden=true;return;}
  host.hidden=false;if(label.textContent!==copy)label.textContent=copy;
  card.querySelector('button').textContent=step===5?'بستن راهنما':'رد کردن راهنما';
  const x=Math.max(16,Math.min(innerWidth-16,p.x)),y=Math.max(16,Math.min(innerHeight-16,p.y));
  ring.style.left=x+'px';ring.style.top=y+'px';
  const w=card.offsetWidth,h=card.offsetHeight;
  let left=Math.max(12,Math.min(innerWidth-w-12,x-w/2)),top=y+h+70<innerHeight?y+52:y-h-52;
  top=Math.max(10,Math.min(innerHeight-h-10,top));card.style.left=left+'px';card.style.top=top+'px';
  const startX=left+w/2,startY=top>y?top:top+h,dx=x-startX,dy=y-startY;
  arrow.style.left=startX+'px';arrow.style.top=startY+'px';arrow.style.width=Math.max(0,Math.hypot(dx,dy)-14)+'px';arrow.style.transform='rotate('+Math.atan2(dy,dx)+'rad)';
 }
 requestAnimationFrame(update);
}
