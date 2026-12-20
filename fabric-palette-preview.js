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
   url:sw.thumbUrl||sw.albedoUrl||(sw.colorOnly?solidURL(sw.hexColor):''),hex:sw.hexColor,source:sw.albedoUrl||sw.colorOnly?'cloud:'+sw.code:null,legacySource:sw.legacySource||''}));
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
 button.type='button';button.textContent='↶';button.title='بازگرداندن متریال اصلی';
 button.setAttribute('aria-label',button.title);button.onclick=onReset;return button;
}
async function loadImage(url){
 if(!url)throw Error('Missing image');
 // Private previews use the same on-demand signing and account cache as textures.
 let objectURL=null;
 try{
  if(new URL(url,location.href).pathname.startsWith('/storage/v1/object/sign/chido-assets/')){
   const {loadTextureBlob}=await import('./model-asset-cache.js?v=20261214sync28');
   objectURL=URL.createObjectURL(await loadTextureBlob(url));
  }
  return await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=objectURL||url;});
 }finally{if(objectURL)URL.revokeObjectURL(objectURL);}
}

export function paletteDisplayIndex(count,x,width){return Math.max(0,Math.min(count-1,Math.floor(x/Math.max(1,width)*count)));}
function installCss(){
 if(document.getElementById('chido-kalite-preview-css'))return;
 const style=el('style');style.id='chido-kalite-preview-css';style.textContent=`
 .chido-kalite-preview{display:flex;flex-direction:column;gap:2px;width:min(calc(50vw - 20px),var(--kalite-width,650px));max-width:100%;min-width:0;direction:rtl;color:#415547}
 .chido-kalite-tabs{display:flex;gap:2px;overflow-x:auto;flex-wrap:nowrap;scrollbar-width:thin;min-width:0;border-bottom:1px solid #d3c9b8;align-items:flex-end;touch-action:pan-x}
 .chido-kalite-tabs>[role=tab],#overlay .quick-material-popover .chido-kalite-tabs>[role=tab]{flex:0 0 auto!important;width:auto!important;min-width:0!important;max-width:none!important;height:22px!important;min-height:22px!important;max-height:22px!important;display:block!important;border:0!important;border-bottom:2px solid transparent!important;border-radius:4px 4px 0 0!important;background:transparent!important;box-shadow:none!important;color:#415547;font:inherit;font-size:13px!important;line-height:16px!important;font-weight:400!important;white-space:nowrap;padding:1px 7px!important;margin:0!important;cursor:pointer}
 .chido-kalite-tabs>[aria-selected=true],#overlay .quick-material-popover .chido-kalite-tabs>[aria-selected=true]{background:#e3ecdf!important;border-bottom-color:#39805f!important;color:#295441!important;font-weight:600!important}
 .chido-kalite-scroll{direction:ltr;position:relative;overflow-x:auto;overflow-y:hidden;min-width:0;width:100%;padding:2px 0 3px;scrollbar-width:thin;overscroll-behavior-x:contain}
 .chido-kalite-track{position:relative;height:54px;min-width:100%;touch-action:none;user-select:none;cursor:ew-resize;outline-offset:-2px}
 .chido-kalite-strip{display:block;width:100%;height:100%;border-radius:4px;background:#e7ded1;pointer-events:none}
 .chido-kalite-marker{position:absolute;top:0;height:100%;box-sizing:border-box;border:3px solid white;box-shadow:inset 0 0 0 1px #387451,0 1px 4px #0005;border-radius:4px;pointer-events:none}
 .chido-kalite-marker.pending{border-color:#e0b95e}
 .chido-kalite-marker[hidden],.chido-kalite-note[hidden],.chido-kalite-scroll[hidden]{display:none!important}
 .chido-kalite-note{font-size:13px;line-height:1.3;color:#956036;text-align:right}
 @media(max-width:600px){.chido-kalite-preview{width:min(calc(100vw - 22px),var(--kalite-width,650px))}.chido-kalite-track{height:50px}}
 `;
 document.head.append(style);
}
export function mountMaterialPalette(host,mesh,slotIndex,families,roleLabel,{chosen,onSelect=()=>{},onReset=()=>{},reselect=false}={}){
 installCss();
 let slots=selections.get(mesh);if(!slots){slots=new Map();selections.set(mesh,slots);}
 const key=roleLabel+':'+slotIndex;
 let state=slots.get(key);if(!state){state={familyId:null};slots.set(key,state);}
 let current=chosen,target=chosen,request=0,paintVersion=0,lastSignature='',activeId=null,drag=null,raf=0;
 const panel=el('div','chido-kalite-preview'),tabs=el('div','chido-kalite-tabs'),rail=el('div','chido-kalite-scroll'),track=el('div','chido-kalite-track'),strip=el('canvas','chido-kalite-strip'),marker=el('div','chido-kalite-marker'),note=el('div','chido-kalite-note');
 tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','کالیته '+roleLabel);
 track.tabIndex=0;track.setAttribute('role','slider');track.setAttribute('aria-label','رنگ '+roleLabel);
 note.setAttribute('role','status');note.hidden=true;
 track.append(strip,marker);rail.append(track);panel.append(tabs,rail,note);host.append(panel);
 const family=()=>families.find(f=>f.id===state.familyId);
 const matches=(sw,source)=>!!source&&(sw.source===source||sw.legacySource===source);
 function status(message=''){note.textContent=message;note.hidden=!message;}
 function indexOf(source){return family()?.samples.findIndex(sw=>matches(sw,source))??-1;}
 function highlight(){
  const f=family();if(!f)return;
  const wanted=indexOf(target),applied=indexOf(current),i=wanted>=0?wanted:applied;
  marker.hidden=i<0;marker.classList.toggle('pending',wanted>=0&&target!==current);
  if(i>=0){marker.style.left=(i/f.count*100)+'%';marker.style.width=(100/f.count)+'%';track.dataset.swatchId=f.samples[i].id;}
  else delete track.dataset.swatchId;
  track.setAttribute('aria-valuemin','1');track.setAttribute('aria-valuemax',String(f.count));track.setAttribute('aria-valuenow',String(Math.max(0,i)+1));track.setAttribute('aria-valuetext',i>=0?f.samples[i].label:'انتخاب نشده');
 }
 async function choose(i,repeat=false){
  const f=family();if(!f)return;const sw=f.samples[Math.max(0,Math.min(f.count-1,i))];
  if(!sw?.source){status('تکسچر این رنگ در دسترس نیست');return;}
  if(sw.source===target&&!(repeat&&(typeof reselect==='function'?reselect():reselect)&&target===current))return;
  const ticket=++request;target=sw.source;highlight();status('');
  try{const ok=await onSelect(sw.source);if(ticket!==request)return;
   if(ok===false){target=current;highlight();status('تکسچر اعمال نشد');return;}
   current=target=sw.source;highlight();
  }catch(error){if(ticket===request){target=current;highlight();status(error?.message||'تکسچر دریافت نشد');}}
 }
 function stopDrag(){drag=null;if(raf){cancelAnimationFrame(raf);raf=0;}}
 function pointerIndex(x){const r=track.getBoundingClientRect();return paletteDisplayIndex(family().count,x-r.left,r.width);}
 function moveSelection(x,repeat=false){if(family())void choose(pointerIndex(x),repeat);}
 function edgeScroll(){
  if(!drag||!panel.isConnected){stopDrag();return;}
  const r=rail.getBoundingClientRect(),band=22;
  const speed=drag.x<r.left+band?-Math.min(12,(r.left+band-drag.x)*.45):drag.x>r.right-band?Math.min(12,(drag.x-r.right+band)*.45):0;
  if(speed){rail.scrollLeft+=speed;moveSelection(drag.x);}
  raf=requestAnimationFrame(edgeScroll);
 }
 track.addEventListener('pointerdown',e=>{if(!family()||e.pointerType==='mouse'&&e.button!==0)return;e.preventDefault();e.stopPropagation();drag={id:e.pointerId,x:e.clientX};track.setPointerCapture(e.pointerId);moveSelection(e.clientX,true);if(!raf)raf=requestAnimationFrame(edgeScroll);});
 track.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId){e.preventDefault();e.stopPropagation();drag.x=e.clientX;moveSelection(e.clientX);}});
 for(const event of ['pointerup','pointercancel','lostpointercapture'])track.addEventListener(event,e=>{if(drag?.id===e.pointerId)stopDrag();});
 track.addEventListener('keydown',e=>{const f=family();if(!f)return;const i=Math.max(0,indexOf(target));const n={ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:f.count-1}[e.key];if(n!==undefined){e.preventDefault();const next=Math.min(f.count-1,Math.max(0,n));void choose(next);const w=track.offsetWidth/f.count,x=next*w;if(x<rail.scrollLeft)rail.scrollLeft=x;else if(x+w>rail.scrollLeft+rail.clientWidth)rail.scrollLeft=x+w-rail.clientWidth;}});
 rail.addEventListener('wheel',e=>{if(rail.scrollWidth>rail.clientWidth&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();rail.scrollLeft+=e.deltaY;}},{passive:false});
 let drawVisible=null;
 rail.addEventListener('scroll',()=>drawVisible?.());
 function activate(id,force=false){
  state.familyId=id;const f=family();if(!f)return;rail.hidden=false;
  panel.style.setProperty('--kalite-width',Math.max(3,Math.min(10,f.count))*65+'px');
  for(const button of tabs.children)button.setAttribute('aria-selected',String(button.dataset.familyId===id));
  const signature=JSON.stringify([f.id,f.mode,f.bounds,f.url,f.samples.map(sw=>[sw.id,sw.source,sw.label,sw.hex,sw.url])]);
  if(!force&&signature===lastSignature&&activeId===id){highlight();return;}
  const left=activeId===id?rail.scrollLeft:0;activeId=id;lastSignature=signature;stopDrag();drawVisible=null;
  const version=++paintVersion;track.style.width=(Math.max(1,f.count/10)*100)+'%';
  strip.width=f.count*100;strip.height=100;const ctx=strip.getContext('2d');
  f.samples.forEach((sw,i)=>{ctx.fillStyle=sw.hex||'#e7ded1';ctx.fillRect(i*100,0,100,100);});
  rail.scrollLeft=left;highlight();status('');
  const alive=()=>version===paintVersion&&panel.isConnected;
  const drawCell=(img,i,x=0,w=img.width)=>{const cw=Math.min(w,img.height),sx=x+(w-cw)/2,h=cw;ctx.drawImage(img,sx,(img.height-h)/2,cw,h,i*100,0,100,100);};
  const individual=()=>{
   if(!alive())return;
   const requested=new Set();
   drawVisible=()=>{if(!alive())return;
    const width=track.offsetWidth||f.count*100,cell=width/f.count,start=Math.max(0,Math.floor(rail.scrollLeft/cell)),end=Math.min(f.count,Math.ceil((rail.scrollLeft+(rail.clientWidth||width))/cell));
    for(let i=start;i<end;i++){if(requested.has(i)||!f.samples[i]?.url)continue;requested.add(i);void loadImage(f.samples[i].url).then(img=>{if(alive())drawCell(img,i);}).catch(error=>{if(alive())console.warn('Kalite preview unavailable',f.samples[i].id,error);});}
   };
   drawVisible();
  };
  if(f.mode==='horizontal'&&f.url){
   void loadImage(f.url).then(img=>{if(!alive())return;const b=paletteBounds(f);for(let i=0;i<f.count;i++)drawCell(img,i,b[i]*img.width,(b[i+1]-b[i])*img.width);}).catch(error=>{if(alive()){status(error?.message||'تصویر پالت دریافت نشد');}});
  }else individual();
 }
 function update(next){
  families=next||[];
  if(!families.length){tabs.replaceChildren();rail.hidden=true;activeId=null;lastSignature='';status('کالیته '+roleLabel+' در دسترس نیست');return;}
  const selectedFamily=families.find(f=>f.samples.some(sw=>matches(sw,current)));
  if(!family())state.familyId=selectedFamily?.id||families[0].id;
  const tabsKey=JSON.stringify(families.map(f=>[f.id,f.name]));
  if(tabs.dataset.key!==tabsKey){const left=tabs.scrollLeft;tabs.replaceChildren();for(const f of families){const t=el('button');t.type='button';t.dataset.familyId=f.id;t.setAttribute('role','tab');t.textContent=f.name;t.addEventListener('click',()=>activate(f.id));tabs.append(t);}tabs.dataset.key=tabsKey;tabs.scrollLeft=left;}
  activate(state.familyId);status('');
 }
 update(families);
 return {update,status};
}
