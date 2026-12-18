import {mountMaterialPalette,buildMaterialPalettes,materialResetButton} from './fabric-palette-preview.js?v=20261219kalite3';
import {refreshCloudMaterialsV3} from './chido-cloud.js';
import {listCloudMaterialFamilies} from './cloud-product-registry.js';
import {modelMaterialSlots,materialPresets,ROLE_LABELS} from './material-roles.js?v=20261217pick3';

const activePanels=new WeakMap();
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
export function renderMaterialSlotThumbnails(host,studio,mesh,slotIndex,{notify=()=>{},membership=null}={}){
 const descriptor=materialSlotDescriptors(mesh)[slotIndex];
 activePanels.get(host)?.dispose?.();
 const panel={};
 activePanels.set(host,panel);
 host.replaceChildren();
 if(!descriptor)return;
 if(descriptor.role==='fabric'||descriptor.role==='wood'){
  const role=descriptor.role;
  let serial=0;
  const apply=async source=>{
   const ticket=++serial;
   try{const ok=await applyTracked(studio,slotIndex,source?{source}:null,mesh);if(ticket===serial&&!ok&&host.isConnected)notify('متریال قابل تغییر نیست');return ok;}
   catch(e){if(ticket===serial&&host.isConnected)notify(e?.message||'تکسچر بارگذاری نشد');return false;}
  };
  const palettes=()=>buildMaterialPalettes(role,listCloudMaterialFamilies(role),materialPresets(role));
  const chosen=mesh.userData.materialSlotStyles?.[slotIndex]?.source;
  const view=mountMaterialPalette(host,mesh,slotIndex,palettes(),ROLE_LABELS[role],{chosen,onSelect:apply});
  const current=()=>activePanels.get(host)===panel&&host.isConnected;
  const update=()=>{if(current())view.update(palettes());else panel.dispose?.();};
  globalThis.addEventListener?.('chido-kalite-catalog',update);panel.dispose=()=>globalThis.removeEventListener?.('chido-kalite-catalog',update);
  // Always request the current catalogue on open, regardless of focus, selection or model sync.
  if(navigator.onLine!==false)void refreshCloudMaterialsV3({membership,onCatalog:update})
   .then(()=>{if(current())view.update(palettes());})
   .catch(error=>{if(current())view.status(error?.message||'دریافت کالیته‌ها ناموفق بود');console.warn('Kalite refresh unavailable',error);});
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
