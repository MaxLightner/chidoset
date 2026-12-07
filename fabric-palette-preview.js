// Preview only. Family-specific image positions are independent of the 3D material.
const ROOT='https://oyaz.ir/wp-content/uploads/2025/06/';
export const FABRIC_PALETTES=[
 {id:'hermano',name:'هرمانو',count:9,file:'hermano.webp',source:ROOT+'IMG_6659-scaled.webp',bounds:[0,.081,.174,.261,.359,.455,.545,.63,.73,1],mode:'horizontal'},
 {id:'kevin',name:'کوین',count:7,file:'kevin.webp',source:ROOT+'IMG_6681-scaled.webp',crops:[[.15,.085],[.32,.18],[.46,.30],[.605,.42],[.70,.59],[.78,.77],[.925,.875]],mode:'samples'},
 {id:'oris',name:'اریس',count:4,file:'oris.webp',source:ROOT+'IMG_6613-1-scaled.webp',crops:[[.87,.10],[.70,.40],[.53,.65],[.27,.89]],mode:'samples'}
];
export function paletteBounds(family){return family.bounds||Array.from({length:family.count+1},(_,i)=>i/family.count);}
export function paletteIndex(family,x){const b=paletteBounds(family);const p=Math.max(0,Math.min(1,x));for(let i=0;i<family.count;i++)if(p<b[i+1])return i;return family.count-1;}
// Wood uses the existing catalogue's actual thumbnail/albedo images, not RGB swatches.
// Keep the supplied order and stable sample IDs; counts are per family.
export function buildWoodPalettes(cloudFamilies=[],presets=[]){
 const result=cloudFamilies.map(f=>{
  const samples=(f.swatches||[]).filter(sw=>sw.thumbUrl||sw.albedoUrl)
   .map(sw=>({id:'cloud:'+sw.code,label:sw.name,url:sw.thumbUrl||sw.albedoUrl}));
  return {id:'wood-family:'+f.code,name:f.name||f.code,mode:'individual',count:samples.length,samples};
 }).filter(f=>f.count>0);
 const seen=new Set(result.flatMap(f=>f.samples.map(sw=>sw.id)));
 const fallback=presets.filter(p=>p.url&&!seen.has(p.source)&&!p.source.startsWith('cloud:'))
  .map(p=>({id:p.source,label:p.label,url:p.url}));
 if(fallback.length)result.push({id:'wood-library',name:'کالیته چوب',mode:'individual',count:fallback.length,samples:fallback});
 return result;
}
const selections=new WeakMap();
function el(tag,cls){const n=document.createElement(tag);if(cls)n.className=cls;return n;}
function loadImage(url){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=url;});}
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
export function mountFabricPalettePreview(host,mesh,slotIndex){
 return mountMaterialPalettePreview(host,mesh,slotIndex,FABRIC_PALETTES,'پارچه');
}
export function mountWoodPalettePreview(host,mesh,slotIndex,families){
 return mountMaterialPalettePreview(host,mesh,slotIndex,families,'چوب');
}
function mountMaterialPalettePreview(host,mesh,slotIndex,families,roleLabel){
 installCss();
 if(!families.length){const empty=el('small','chido-kalite-note');empty.textContent='کالیته '+roleLabel+' در دسترس نیست';host.append(empty);return;}
 let slots=selections.get(mesh);if(!slots){slots=new Map();selections.set(mesh,slots);}
 const stateKey=roleLabel+':'+slotIndex;
 let state=slots.get(stateKey);if(!state){state={family:0,indices:{}};slots.set(stateKey,state);}
 state.family=Math.max(0,Math.min(families.length-1,state.family));
 const panel=el('div','chido-kalite-preview'),tabs=el('div','chido-kalite-tabs'),slider=el('div','chido-kalite-slider');
 tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','خانواده '+roleLabel);
 slider.tabIndex=0;slider.setAttribute('role','slider');slider.setAttribute('aria-label','نمونه '+roleLabel);
 const strip=el('canvas','chido-kalite-strip'),marker=el('canvas','chido-kalite-marker'),note=el('div','chido-kalite-note');
 strip.width=1400;strip.height=230;marker.width=256;marker.height=256;note.setAttribute('aria-live','polite');
 slider.append(strip,marker);panel.append(tabs,slider,note);host.append(panel);
 let rev=0,ready=false,drag=null,img=null,usingLocal=false,individualImages=[];
 const family=()=>families[state.family];
 const index=()=>Math.max(0,Math.min(family().count-1,state.indices[family().id]??0));
 const ctx=strip.getContext('2d'),mctx=marker.getContext('2d');
 function drawMarker(){
  const f=family(),b=paletteBounds(f),i=index(),p=(b[i]+b[i+1])/2;
  marker.style.left=(p*100)+'%';
  slider.setAttribute('aria-valuemin','1');slider.setAttribute('aria-valuemax',String(f.count));slider.setAttribute('aria-valuenow',String(i+1));slider.setAttribute('aria-valuetext',f.name+' '+(i+1)+' از '+f.count);
  mctx.clearRect(0,0,256,256);
  if(ready&&f.mode==='individual'){
   const sw=f.samples[i],sampleImage=individualImages[i];
   slider.dataset.swatchId=sw.id;
   if(sampleImage)cropCover(mctx,sampleImage,.5,.5,sampleImage.width,sampleImage.height,0,0,256,256);
   note.textContent=f.name+' · '+sw.label+' · '+(i+1)+' / '+f.count+(sampleImage?' · پیش‌نمایش':' · تصویر در دسترس نیست');
   return;
  }
  slider.dataset.swatchId=f.id+':'+(i+1);
  if(ready&&img){
   if(usingLocal||f.mode==='horizontal'){
    const cx=(b[i]+b[i+1])/2;
    cropCover(mctx,img,cx,.5,(b[i+1]-b[i])*img.width*.85,img.height*.9,0,0,256,256);
   }else{
    const [cx,cy]=f.crops[i];cropCover(mctx,img,cx,cy,img.width*.085,img.height*.12,0,0,256,256);
   }
   note.textContent=f.name+' · '+(i+1)+' / '+f.count+' · پیش‌نمایش';
  }
 }
 function drawStrip(){
  const f=family(),b=paletteBounds(f);
  ctx.clearRect(0,0,strip.width,strip.height);
  if(f.mode==='individual'){
   for(let i=0;i<f.count;i++){
    const x=Math.round(b[i]*strip.width),w=Math.round(b[i+1]*strip.width)-x,sw=individualImages[i];
    if(sw)cropCover(ctx,sw,.5,.5,sw.width,sw.height,x,0,w,strip.height);
   }
   return;
  }
  if(usingLocal||f.mode==='horizontal'){
   // Draw the real horizontal palette, keeping the actual sample boundaries.
   const targetRatio=strip.width/strip.height;
   const h=Math.min(img.height,img.width/targetRatio);
   ctx.drawImage(img,0,(img.height-h)/2,img.width,h,0,0,strip.width,strip.height);
  }else{
   for(let i=0;i<f.count;i++){
    const x=Math.round(b[i]*strip.width),w=Math.round(b[i+1]*strip.width)-x;
    const [cx,cy]=f.crops[i];cropCover(ctx,img,cx,cy,img.width*.09,img.height*.13,x,0,w,strip.height);
   }
  }
 }
 async function activate(k){
  state.family=k;const f=family(),v=++rev;ready=false;img=null;individualImages=[];drag=null;
  [...tabs.children].forEach((t,j)=>t.setAttribute('aria-selected',String(j===k)));
  ctx.clearRect(0,0,strip.width,strip.height);mctx.clearRect(0,0,256,256);note.textContent='در حال بارگذاری کالیته…';drawMarker();
  if(f.mode==='individual'){
   const loaded=await Promise.all(f.samples.map(sw=>loadImage(sw.url).catch(()=>null)));
   if(v!==rev||!panel.isConnected)return;
   individualImages=loaded;ready=true;drawStrip();drawMarker();return;
  }
  let loaded,local=false;
  try{loaded=await loadImage(new URL('./assets/fabric-palettes/'+f.file,import.meta.url).href);local=true;}
  catch{try{loaded=await loadImage(f.source);}catch{if(v===rev)note.textContent='تصویر کالیته در دسترس نیست';return;}}
  if(v!==rev||!panel.isConnected)return;
  img=loaded;usingLocal=local;ready=true;drawStrip();drawMarker();
 }
 function choose(i){const f=family();state.indices[f.id]=Math.max(0,Math.min(f.count-1,i));drawMarker();}
 function move(e){const r=strip.getBoundingClientRect();if(r.width)choose(paletteIndex(family(),(e.clientX-r.left)/r.width));}
 slider.addEventListener('pointerdown',e=>{if(e.button!==0&&e.pointerType==='mouse')return;drag=e.pointerId;slider.setPointerCapture(e.pointerId);move(e);});
 slider.addEventListener('pointermove',e=>{if(drag===e.pointerId)move(e);});
 for(const event of ['pointerup','pointercancel','lostpointercapture'])slider.addEventListener(event,e=>{if(drag===e.pointerId)drag=null;});
 slider.addEventListener('keydown',e=>{const n={ArrowRight:index()+1,ArrowLeft:index()-1,Home:0,End:family().count-1}[e.key];if(n!==undefined){e.preventDefault();choose(n);}});
 families.forEach((f,k)=>{const t=el('button');t.type='button';t.setAttribute('role','tab');t.textContent=f.name;t.addEventListener('click',()=>void activate(k));tabs.append(t);});
 if(typeof ResizeObserver!=='undefined'){const observer=new ResizeObserver(()=>{if(!panel.isConnected){observer.disconnect();return;}drawMarker();});observer.observe(slider);}
 void activate(state.family);
}
