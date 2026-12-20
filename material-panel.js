import {mountMaterialPalette,buildMaterialPalettes,materialResetButton} from './fabric-palette-preview.js?v=20261220mat1';
import {refreshCloudMaterialsV3} from './chido-cloud.js';
import {listCloudMaterialFamilies} from './cloud-product-registry.js';
import {modelMaterialSlots,materialPresets,ROLE_LABELS} from './material-roles.js?v=20261217pick3';

const activePanels=new WeakMap(),materialQueues=new WeakMap();
const GROUP_PREF='chido:apply-material-to-set';
function readGroupPreference(){try{return localStorage.getItem(GROUP_PREF)!=='0';}catch{return true;}}
function writeGroupPreference(enabled){try{localStorage.setItem(GROUP_PREF,enabled?'1':'0');}catch{}}
let groupPreference=readGroupPreference();
function groupMembers(studio,mesh){
 const {setInstanceId:id,setId}=mesh.userData||{};
 const controller=id&&studio.setControllers?.get(id);
 if(!setId||controller?.userData?.setId!==setId)return [mesh];
 return studio.items.filter(m=>m.userData.setInstanceId===id&&m.userData.setId===setId&&!m.userData.disposed);
}
// Match the ordinal shown on the existing material toolbar, not the GLB slot
// index (which varies across sofas, tables and chairs).
function correspondingSlot(mesh,role,ordinal){
 return materialSlotDescriptors(mesh).filter(s=>s.role===role)[ordinal]?.id;
}
function enqueueMaterial(studio,task){
 const previous=materialQueues.get(studio)||Promise.resolve();
 const next=previous.catch(()=>{}).then(task);
 materialQueues.set(studio,next);
 return next;
}
async function applyToMembers(studio,mesh,slotIndex,role,ordinal,style,targets,beforeChange){
 const valid=m=>studio.items.includes(m)&&!m.userData.disposed;
 // Resolve models still downloading before deriving their role/slot indices.
 await Promise.allSettled(targets.map(async m=>{
  if(m.userData.imported&&!m.userData.modelLoaded&&m.userData.loadPromise)await m.userData.loadPromise;
  if(m.userData.restoringMaterials)await m.userData.restoringMaterials;
 }));
 if(!valid(mesh))return {ok:false,failed:0};
 const jobs=[];let failed=0;
 for(const m of targets){
  if(!valid(m)||!m.userData.imported)continue;
  if(!m.getObjectByName('imported-visual')){failed++;continue;}
  const index=m===mesh?slotIndex:correspondingSlot(m,role,ordinal);
  if(index!==undefined)jobs.push({m,index});
 }
 if(!jobs.length)return {ok:false,failed};
 beforeChange(studio);
 const results=await Promise.allSettled(jobs.map(({m,index})=>applyTracked(studio,index,style,m)));
 const ok=results.some((r,i)=>jobs[i].m===mesh&&r.status==='fulfilled'&&r.value===true);
 failed+=results.filter(r=>r.status==='rejected'||!r.value).length;
 return {ok,failed,error:results.find(r=>r.status==='rejected')?.reason};
}
async function applyTracked(studio,slotIndex,style,mesh){
 const data=mesh.userData;
 data.pendingMaterialChanges=(data.pendingMaterialChanges||0)+1;
 try{return await studio.setMaterialSlotStyle(slotIndex,style,mesh);}
 finally{data.pendingMaterialChanges--;}
}

// Exactly one toolbar icon per GLB material. This is only the thumbnail strip
// opened by that icon; fabric/wood show family tabs and an image palette, no upload.
export function materialSlotDescriptors(mesh){
 if(!mesh)return [];
 if(!mesh.userData?.imported)return [{id:0,name:'رنگ',role:'fabric'}];
 const visual=mesh.getObjectByName('imported-visual');
 return modelMaterialSlots(visual).map((slot,id)=>({id,name:slot.name,role:slot.role}));
}
export function renderMaterialSlotThumbnails(host,studio,mesh,slotIndex,{notify=()=>{},membership=null,beforeChange=()=>{}}={}){
 const descriptor=materialSlotDescriptors(mesh)[slotIndex];
 activePanels.get(host)?.dispose?.();
 const panel={};
 activePanels.set(host,panel);
 host.replaceChildren();
 if(!descriptor)return;
 if(descriptor.role==='fabric'||descriptor.role==='wood'){
  const role=descriptor.role;
  const ordinal=materialSlotDescriptors(mesh).filter(s=>s.role===role).findIndex(s=>s.id===slotIndex);
  const canGroup=groupMembers(studio,mesh).length>1;
  let checkbox=null;
  if(canGroup){
   const label=document.createElement('label');label.className='material-set-option';
   checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=groupPreference;
   checkbox.addEventListener('change',()=>{groupPreference=checkbox.checked;writeGroupPreference(groupPreference);});
   const text=document.createElement('span');text.textContent='اعمال به کل ست';label.append(checkbox,text);host.append(label);
  }
  let serial=0;
  const apply=async source=>{
   const ticket=++serial,targets=checkbox?.checked?groupMembers(studio,mesh):[mesh];
   try{
    const result=await enqueueMaterial(studio,async()=>{
     if(ticket!==serial)return {ok:false,failed:0};
     return applyToMembers(studio,mesh,slotIndex,role,ordinal,source?{source}:null,targets,beforeChange);
    });
    if(ticket===serial&&host.isConnected){
     if(!result.ok)notify(result.error?.message||'متریال قابل تغییر نیست');
     else if(result.failed)notify('متریال اعمال شد؛ '+result.failed+' قطعه قابل تغییر نبود یا هنوز بارگذاری نشده است.');
    }
    return result.ok;
   }catch(e){if(ticket===serial&&host.isConnected)notify(e?.message||'تکسچر بارگذاری نشد');return false;}
  };
  const palettes=()=>buildMaterialPalettes(role,listCloudMaterialFamilies(role),materialPresets(role));
  const chosen=mesh.userData.materialSlotStyles?.[slotIndex]?.source;
  const view=mountMaterialPalette(host,mesh,slotIndex,palettes(),ROLE_LABELS[role],{chosen,onSelect:apply,reselect:()=>!!checkbox?.checked});
  const current=()=>activePanels.get(host)===panel&&host.isConnected;
  const update=()=>{if(current())view.update(palettes());else panel.dispose?.();};
  globalThis.addEventListener?.('chido-kalite-catalog',update);panel.dispose=()=>globalThis.removeEventListener?.('chido-kalite-catalog',update);
  // Always request the current catalogue on open, regardless of focus, selection or model sync.
  void refreshCloudMaterialsV3({membership,onCatalog:update})
   .then(()=>{if(current())view.update(palettes());})
   .catch(error=>{if(current()&&navigator.onLine!==false)view.status(error?.message||'دریافت کالیته‌ها ناموفق بود');console.warn('Kalite refresh unavailable',error);});
  return;
 }
 const escape=text=>String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const presets=materialPresets(descriptor.role);
 const chosen=mesh.userData.materialSlotStyles?.[slotIndex]?.source;
 const rail=document.createElement('div');rail.className='material-slot-thumbnails';rail.setAttribute('aria-label',descriptor.name);
 rail.innerHTML=presets.map((preset,i)=>'<button type="button" data-preset="'+i+'" class="'+(chosen===preset.source?'selected':'')+'" title="'+escape(preset.label)+'">'+
  '<img src="'+escape(preset.url)+'" alt="" loading="lazy"><small>'+escape(preset.label)+'</small></button>').join('');
 const status=document.createElement('small');status.className='material-slot-status';status.setAttribute('role','status');
 const footer=document.createElement('div');footer.className='material-restore-row';
 footer.append(materialResetButton(()=>void apply(null)),status);
 host.append(rail,footer);
 let requestVersion=0;
 const apply=async style=>{
  const version=++requestVersion;
  status.textContent='در حال اعمال…';
  try{
   const ok=await applyTracked(studio,slotIndex,style,mesh);
   if(version!==requestVersion||!host.isConnected||studio.selected!==mesh)return;
   status.textContent=ok?'':'متریال قابل تغییر نیست';
   if(ok){
    rail.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('selected',!!style&&presets[Number(b.dataset.preset)].source===style.source));
   }
  }catch(error){
   if(version!==requestVersion)return;
   status.textContent='اعمال نشد';
   notify(error?.message||'تکسچر بارگذاری نشد');
  }
 };
 rail.querySelectorAll('[data-preset]').forEach(button=>button.onclick=()=>{
  const preset=presets[Number(button.dataset.preset)];if(preset)void apply({source:preset.source});
 });
}

// Older, non-AR material dialog integration: no nested material selection.
export function mountMaterialPanel(host,studio,mesh,options={}){
 renderMaterialSlotThumbnails(host,studio,mesh,0,options);
}
