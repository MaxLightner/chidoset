// Studio-managed catalogue. Never interpret slider position as a material ID.
export function paletteBounds(family){
 const b=family.bounds;
 if(Array.isArray(b)&&b.length===family.count+1&&b[0]===0&&b[b.length-1]===1&&b.every((n,i)=>Number.isFinite(n)&&(i===0||n>b[i-1])))return b;
 return Array.from({length:family.count+1},(_,i)=>i/family.count);
}
export function paletteIndex(family,x){
 const b=paletteBounds(family),p=Math.max(0,Math.min(1,x));
 for(let i=0;i<family.count;i++)if(p<b[i+1])return i;
 return family.count-1;
}
function slotNumber(f,sw){
 const prefix=f.code+'-';const suffix=String(sw.code||'').startsWith(prefix)?String(sw.code).slice(prefix.length):'';
 return /^\d{2,3}$/.test(suffix)?Number(suffix):0;
}
function solidURL(hex){const c=document.createElement('canvas');c.width=c.height=8;const ctx=c.getContext('2d');ctx.fillStyle=/^#[0-9a-f]{6}$/i.test(hex||'')?hex:'#d6cfc7';ctx.fillRect(0,0,8,8);return c.toDataURL('image/jpeg',1);}
export function buildMaterialPalettes(role,cloudFamilies=[],presets=[]){
 const result=cloudFamilies.filter(f=>!f.kind||f.kind===role).map(f=>{
  const ordered=[...(f.swatches||[])].sort((a,b)=>
   (Number(a.sortOrder)||0)-(Number(b.sortOrder)||0)||
   slotNumber(f,a)-slotNumber(f,b)||String(a.code).localeCompare(String(b.code)));
  const samples=ordered.map(sw=>({id:'cloud:'+sw.code,label:sw.name||sw.code,
   url:sw.thumbUrl||sw.albedoUrl||(sw.colorOnly?solidURL(sw.hexColor):''),source:sw.albedoUrl||sw.colorOnly?'cloud:'+sw.code:null,legacySource:sw.legacySource||''}));
  // The Studio creates contiguous numbered slots. Do not mis-map an image
  // if the registered count is inconsistent or deleted slots leave gaps.
  const count=samples.length;
  const contiguous=ordered.every((sw,i)=>slotNumber(f,sw)===i+1);
  const strip=!!f.paletteUrl&&count>0&&(!f.paletteCount||f.paletteCount===count)&&contiguous;
  return {id:f.code,name:f.name||f.code,groupName:f.groupName,count,samples,
   mode:strip?'horizontal':'individual',url:strip?f.paletteUrl:'',bounds:strip?f.paletteBounds:null};
 }).filter(f=>f.count>0&&(f.url||f.samples.some(sw=>sw.url)));
 const legacySeen=new Set(result.flatMap(f=>f.samples.map(sw=>sw.legacySource).filter(Boolean)));
 const fallback=(role==='fabric'||role==='wood'?[]:presets).filter(p=>p.url&&!p.source.startsWith('cloud:')&&!legacySeen.has(p.source))
  .map(p=>({id:p.source,label:p.label,url:p.url,source:p.source}));
 if(fallback.length)result.push({id:role+'-legacy',name:role==='wood'?'چوب‌های چیدو':'پارچه‌های چیدو',mode:'individual',count:fallback.length,samples:fallback});
 return result;
}
const selections=new WeakMap();
function el(tag,cls){const n=document.createElement(tag);if(cls)n.className=cls;return n;}
export function materialResetButton(onReset){
 const button=el('button','material-restore-button');
 button.type='button';
 button.textContent='↶';
 button.title='بازگرداندن متریال اصلی';
 button.setAttribute('aria-label',button.title);
 button.onclick=onReset;
 return button;
}
function loadImage(url){return new Promise((resolve,reject)=>{if(!url){reject(Error('Missing image'));return;}const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=url;});}
function cropCover(ctx,img,cx,cy,maxW,maxH,x,y,w,h){
 const ratio=w/h;let cw=Math.min(maxW,maxH*ratio),ch=cw/ratio;
 const sx=Math.max(0,Math.min(img.width-cw,cx*img.width-cw/2)),sy=Math.max(0,Math.min(img.height-ch,cy*img.height-ch/2));
 ctx.drawImage(img,sx,sy,cw,ch,x,y,w,h);
}
function installCss(){
 if(document.getElementById('chido-kalite-preview-css'))return;
 const style=el('style');style.id='chido-kalite-preview-css';style.textContent=
 '.chido-kalite-preview{display:flex;flex-direction:column;gap:5px;width:min(430px,calc(100vw - 178px));min-width:0;direction:rtl;color:#415547}'+
 '.chido-kalite-tabs{display:flex;gap:4px;overflow-x:auto;flex-wrap:nowrap}'+
 '.chido-kalite-tabs>button{flex:1 0 auto;border:1px solid #d3c9b8;border-radius:6px;background:#fdfbf5;color:#415547;font:inherit;font-size:11px!important;padding:5px 10px!important;min-height:27px;cursor:pointer}'+
 '.chido-kalite-tabs>button[aria-selected=true]{background:#d5e8d9;border-color:#39805f;color:#295441;font-weight:600}'+
 '.chido-kalite-slider{direction:ltr;position:relative;padding:13px 0;margin-inline:30px;touch-action:none;cursor:ew-resize;outline-offset:2px;min-width:0}'+
 '.chido-kalite-strip{display:block;width:100%;height:57px;border-radius:4px;overflow:hidden;background:#eeeae2}'+
 '.chido-kalite-marker{position:absolute;top:50%;transform:translate(-50%,-50%);width:80px;height:80px;border:3px solid #fff;box-shadow:0 1px 7px #0007;border-radius:7px;box-sizing:border-box;pointer-events:none;background:#eeeae2}'+
 '.chido-kalite-note{font-size:10px;text-align:center;line-height:1.4;min-height:13px;color:#59725c}'+
 '@media(max-width:600px){.chido-kalite-preview{width:min(330px,calc(100vw - 170px))}.chido-kalite-marker{width:63px;height:63px}.chido-kalite-strip{height:49px}.chido-kalite-slider{margin-inline:25px}}';
 document.head.append(style);
}
export function mountMaterialPalette(host,mesh,slotIndex,families,roleLabel,{chosen,onSelect=()=>{},onReset=()=>{}}={}){
 installCss();
 if(!families.length){const empty=el('small','chido-kalite-note');empty.textContent='کالیته '+roleLabel+' در دسترس نیست';host.append(empty);return;}
 let slots=selections.get(mesh);if(!slots){slots=new Map();selections.set(mesh,slots);}
 const stateKey=roleLabel+':'+slotIndex;
 let state=slots.get(stateKey);if(!state){state={familyId:families[0].id,ids:{}};slots.set(stateKey,state);}
 const selectedFamily=families.find(f=>f.samples.some(s=>chosen&&(s.source===chosen||s.legacySource===chosen)));
 if(selectedFamily){state.familyId=selectedFamily.id;state.ids[selectedFamily.id]=selectedFamily.samples.find(s=>s.source===chosen||s.legacySource===chosen).id;}
 if(!families.some(f=>f.id===state.familyId))state.familyId=families[0].id;
 const panel=el('div','chido-kalite-preview'),tabs=el('div','chido-kalite-tabs'),slider=el('div','chido-kalite-slider');
 tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','خانواده '+roleLabel);
 slider.tabIndex=0;slider.setAttribute('role','slider');slider.setAttribute('aria-label','نمونه '+roleLabel);
 const strip=el('canvas','chido-kalite-strip'),marker=el('canvas','chido-kalite-marker'),note=el('div','chido-kalite-note');
 const footer=el('div','material-restore-row'),reset=materialResetButton(()=>{lastSource=undefined;onReset();});
 strip.width=1400;strip.height=230;marker.width=256;marker.height=256;note.setAttribute('aria-live','polite');
 slider.append(strip,marker);footer.append(reset,note);panel.append(tabs,slider,footer);host.append(panel);
 let rev=0,ready=false,drag=null,img=null,individualImages=[],lastSource=chosen;
 const family=()=>families.find(f=>f.id===state.familyId);
 const index=()=>Math.max(0,family().samples.findIndex(s=>s.id===state.ids[family().id]));
 const ctx=strip.getContext('2d'),mctx=marker.getContext('2d');
 function drawMarker(){
  const f=family(),b=paletteBounds(f),i=index(),sw=f.samples[i],p=(b[i]+b[i+1])/2;
  marker.style.left=(p*100)+'%';slider.dataset.swatchId=sw.id;
  slider.setAttribute('aria-valuemin','1');slider.setAttribute('aria-valuemax',String(f.count));slider.setAttribute('aria-valuenow',String(i+1));slider.setAttribute('aria-valuetext',f.name+' '+(i+1)+' از '+f.count);
  mctx.clearRect(0,0,256,256);
  if(!ready)return;
  if(img)cropCover(mctx,img,p,.5,(b[i+1]-b[i])*img.width*.85,img.height*.9,0,0,256,256);
  else if(individualImages[i]){const swimg=individualImages[i];cropCover(mctx,swimg,.5,.5,swimg.width,swimg.height,0,0,256,256);}
  note.textContent=f.name+' · '+sw.label+' · '+(i+1)+' / '+f.count+(sw.source?'':' · تکسچر هنوز موجود نیست');
 }
 function drawStrip(){
  const f=family(),b=paletteBounds(f);ctx.clearRect(0,0,strip.width,strip.height);
  if(img){const h=Math.min(img.height,img.width/(strip.width/strip.height));ctx.drawImage(img,0,(img.height-h)/2,img.width,h,0,0,strip.width,strip.height);return;}
  for(let i=0;i<f.count;i++){
   const x=Math.round(b[i]*strip.width),w=Math.round(b[i+1]*strip.width)-x,sw=individualImages[i];
   if(sw&&w>0)cropCover(ctx,sw,.5,.5,sw.width,sw.height,x,0,w,strip.height);
  }
 }
 function applySelected(){
  const sw=family().samples[index()];
  if(!sw.source||sw.source===lastSource)return;
  lastSource=sw.source;
  Promise.resolve(onSelect(sw.source)).then(ok=>{if(ok===false&&lastSource===sw.source)lastSource=undefined;}).catch(()=>{if(lastSource===sw.source)lastSource=undefined;});
 }
 async function activate(id,apply=false){
  state.familyId=id;const f=family(),v=++rev;ready=false;img=null;individualImages=[];drag=null;
  [...tabs.children].forEach(t=>t.setAttribute('aria-selected',String(t.dataset.familyId===id)));
  ctx.clearRect(0,0,strip.width,strip.height);mctx.clearRect(0,0,256,256);note.textContent='در حال بارگذاری کالیته…';drawMarker();
  if(apply)applySelected();
  let loaded=null;
  if(f.mode==='horizontal')loaded=await loadImage(f.url).catch(()=>null);
  if(v!==rev||!panel.isConnected)return;
  if(loaded)img=loaded;
  else {const images=await Promise.all(f.samples.map(sw=>loadImage(sw.url).catch(()=>null)));if(v!==rev||!panel.isConnected)return;individualImages=images;}
  ready=true;drawStrip();drawMarker();
 }
 function choose(i){const f=family();state.ids[f.id]=f.samples[Math.max(0,Math.min(f.count-1,i))].id;drawMarker();applySelected();}
 function move(e){const r=strip.getBoundingClientRect();if(r.width)choose(paletteIndex(family(),(e.clientX-r.left)/r.width));}
 slider.addEventListener('pointerdown',e=>{if(e.button!==0&&e.pointerType==='mouse')return;drag=e.pointerId;slider.setPointerCapture(e.pointerId);move(e);});
 slider.addEventListener('pointermove',e=>{if(drag===e.pointerId)move(e);});
 for(const event of ['pointerup','pointercancel','lostpointercapture'])slider.addEventListener(event,e=>{if(drag===e.pointerId)drag=null;});
 slider.addEventListener('keydown',e=>{const n={ArrowRight:index()+1,ArrowLeft:index()-1,Home:0,End:family().count-1}[e.key];if(n!==undefined){e.preventDefault();choose(n);}});
 families.forEach(f=>{const t=el('button');t.type='button';t.dataset.familyId=f.id;t.setAttribute('role','tab');t.textContent=f.name;t.addEventListener('click',()=>void activate(f.id,true));tabs.append(t);});
 void activate(state.familyId);
}
