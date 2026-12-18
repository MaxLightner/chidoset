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
function installCss(){
 if(document.getElementById('chido-kalite-preview-css'))return;
 const style=el('style');style.id='chido-kalite-preview-css';style.textContent=`
 .chido-kalite-preview{display:flex;flex-direction:column;gap:5px;width:min(calc(50vw - 20px), 418px);max-width:100%;min-width:0;direction:rtl;color:#415547}
 .chido-kalite-tabs{display:flex;gap:3px;overflow-x:auto;flex-wrap:nowrap;scrollbar-width:thin;min-width:0;border-bottom:1px solid #d3c9b8;align-items:stretch}
 .chido-kalite-tabs>button{flex:0 0 auto;border:0;border-bottom:2px solid transparent;border-radius:4px 4px 0 0;background:transparent;color:#415547;font:inherit;font-size:16px!important;white-space:nowrap;padding:3px 7px!important;min-height:28px!important;cursor:pointer}
 .chido-kalite-tabs>button[aria-selected=true]{background:#e3ecdf;border-bottom-color:#39805f;color:#295441;font-weight:600}
 .chido-kalite-swatches{display:flex;flex-wrap:nowrap;gap:4px;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;direction:rtl;min-width:0;padding:3px 1px 5px;touch-action:pan-x;cursor:grab;overscroll-behavior-x:contain}
 .chido-kalite-swatches:active{cursor:grabbing}
 .chido-kalite-swatch{box-sizing:border-box;flex:0 0 calc((100% - 20px)/6);aspect-ratio:1;min-width:0!important;min-height:0!important;padding:2px!important;border:2px solid transparent;background:#e7ded1;border-radius:6px;overflow:hidden;cursor:pointer}
 .chido-kalite-swatch[aria-pressed=true]{border-color:#39805f;background:#d5e8d9}
 .chido-kalite-swatch.pending{border-color:#bd984b}
 .chido-kalite-swatch canvas,.chido-kalite-swatch img{width:100%;height:100%;display:block;object-fit:cover;border-radius:3px;pointer-events:none}
 .chido-kalite-note{font-size:16px;line-height:1.3;color:#59725c}.chido-kalite-note[hidden]{display:none!important}
 @media(max-width:600px){.chido-kalite-preview{width:min(calc(100vw - 22px), 418px)}}
 `;
 document.head.append(style);
}
function enableDragScroll(rail){
 let drag=null,suppress=false;
 rail.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button===0){drag={id:e.pointerId,x:e.clientX,left:rail.scrollLeft};suppress=false;}});
 rail.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;const dx=e.clientX-drag.x;if(Math.abs(dx)>5){suppress=true;rail.setPointerCapture(e.pointerId);rail.scrollLeft=drag.left-dx;e.preventDefault();}});
 for(const event of ['pointerup','pointercancel','lostpointercapture'])rail.addEventListener(event,()=>{drag=null;});
 rail.addEventListener('click',e=>{if(suppress){e.preventDefault();e.stopImmediatePropagation();suppress=false;}},true);
}
export function mountMaterialPalette(host,mesh,slotIndex,families,roleLabel,{chosen,onSelect=()=>{},onReset=()=>{}}={}){
 installCss();
 let slots=selections.get(mesh);if(!slots){slots=new Map();selections.set(mesh,slots);}
 const stateKey=roleLabel+':'+slotIndex;
 let state=slots.get(stateKey);if(!state){state={familyId:null};slots.set(stateKey,state);}
 let current=chosen,request=0,paintVersion=0,lastSignature='',activeId=null;
 const panel=el('div','chido-kalite-preview'),tabs=el('div','chido-kalite-tabs'),rail=el('div','chido-kalite-swatches'),note=el('div','chido-kalite-note');
 tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','کالیته '+roleLabel);
 rail.setAttribute('aria-label','رنگ‌های '+roleLabel);note.setAttribute('role','status');note.hidden=true;
 panel.append(tabs,rail,note);host.append(panel);enableDragScroll(rail);enableDragScroll(tabs);
 const family=()=>families.find(f=>f.id===state.familyId);
 const matches=sw=>!!current&&(sw.source===current||sw.legacySource===current);
 function status(message=''){note.textContent=message;note.hidden=!message;}
 function highlight(){for(const button of rail.children){const sw=family()?.samples[Number(button.dataset.index)];button.setAttribute('aria-pressed',String(!!sw&&matches(sw)));}}
 async function select(sw,button){
  if(!sw.source){status('تکسچر این رنگ در دسترس نیست');return;}
  const ticket=++request;for(const child of rail.children)child.classList.remove('pending');button.classList.add('pending');
  status('');
  try{const ok=await onSelect(sw.source);if(ticket!==request)return;if(ok===false){status('تکسچر اعمال نشد؛ دوباره تلاش کنید');return;}current=sw.source;highlight();}
  catch(error){if(ticket===request)status(error?.message||'تکسچر دریافت نشد');}
  finally{button.classList.remove('pending');}
 }
 function activate(id,force=false){
  state.familyId=id;const f=family();if(!f)return;
  for(const button of tabs.children)button.setAttribute('aria-selected',String(button.dataset.familyId===id));
  // Renewed signed URLs do not reset a user's scroll position.
  const signature=JSON.stringify([f.id,f.mode,f.bounds,f.url,f.samples.map(sw=>[sw.id,sw.source,sw.label,sw.hex,sw.url])]);
  if(!force&&signature===lastSignature&&activeId===id)return;
  const left=activeId===id?rail.scrollLeft:0;activeId=id;lastSignature=signature;
  const version=++paintVersion;rail.replaceChildren();status('');
  f.samples.forEach((sw,i)=>{
   const button=el('button','chido-kalite-swatch');button.type='button';button.dataset.index=String(i);button.dataset.swatchId=sw.id;button.title=sw.label;button.setAttribute('aria-label',sw.label);
   button.style.backgroundColor=sw.hex||'#e7ded1';
   button.addEventListener('click',()=>{const latest=family()?.samples.find(sample=>sample.id===sw.id);if(latest)void select(latest,button);});rail.append(button);
  });
  rail.scrollLeft=left;highlight();
  const alive=()=>version===paintVersion&&panel.isConnected;
  const individual=()=>{
   if(!alive())return;
   const paint=async i=>{const sw=f.samples[i];if(!sw?.url)return;try{const img=await loadImage(sw.url);if(!alive())return;img.alt='';img.draggable=false;rail.children[i]?.append(img);}catch(error){console.warn('Kalite preview unavailable',sw.id,error);}};
   if(typeof IntersectionObserver==='function'){
    const observer=new IntersectionObserver(items=>{for(const item of items)if(item.isIntersecting){observer.unobserve(item.target);void paint(Number(item.target.dataset.index));}if(!alive())observer.disconnect();},{root:rail});
    for(const button of rail.children)observer.observe(button);
   }else f.samples.forEach((_,i)=>void paint(i));
  };
  // One palette thumbnail for the active family; never load its 18 full textures just to display the tab.
  if(f.mode==='horizontal'&&f.url){
   void loadImage(f.url).then(img=>{
    if(!alive())return;const b=paletteBounds(f);
    f.samples.forEach((sw,i)=>{const canvas=el('canvas');canvas.width=canvas.height=100;const ctx=canvas.getContext('2d');const x=b[i]*img.width,w=(b[i+1]-b[i])*img.width;const h=Math.min(img.height,w);ctx.drawImage(img,x,(img.height-h)/2,w,h,0,0,100,100);rail.children[i]?.append(canvas);});
   }).catch(individual);
  }else individual();
 }
 function update(next){
  families=next||[];
  if(!families.length){tabs.replaceChildren();rail.replaceChildren();activeId=null;lastSignature='';status('کالیته '+roleLabel+' در دسترس نیست');return;}
  const selectedFamily=families.find(f=>f.samples.some(matches));
  if(!family())state.familyId=selectedFamily?.id||families[0].id;
  const tabsKey=JSON.stringify(families.map(f=>[f.id,f.name]));
  if(tabs.dataset.key!==tabsKey){const left=tabs.scrollLeft;tabs.replaceChildren();for(const f of families){const t=el('button');t.type='button';t.dataset.familyId=f.id;t.setAttribute('role','tab');t.textContent=f.name;t.addEventListener('click',()=>activate(f.id));tabs.append(t);}tabs.dataset.key=tabsKey;tabs.scrollLeft=left;}
  activate(state.familyId);status('');
 }
 update(families);
 return {update,status};
}
