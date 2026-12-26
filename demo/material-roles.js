import {librarySwatch,librarySwatchThumbnail} from './asset-library.js?v=0.16.23';
import * as THREE from './vendor/three.module.js';
import {getCloudMaterialSwatch,getCloudMaterialFamily,listCloudMaterialFamilies} from './cloud-product-registry.js';
import {loadTextureBlob} from './model-asset-cache.js?v=20261220live10';
export const MATERIAL_ROLES=['fabric','wood','metal','glass','gold'];
const SUPPORTED_ROLES=[...MATERIAL_ROLES,'detail'];
export const ROLE_LABELS={fabric:'پارچه',wood:'چوب',metal:'فلز',glass:'شیشه',gold:'طلاکاری'};
export function materialRole(name){const lower=String(name||'').toLowerCase(),tokens=lower.split(/[^a-z]+/),matches=MATERIAL_ROLES.filter(role=>tokens.includes(role));if(!matches.length&&/gilt|patina|accent/.test(lower))return 'gold';if(!matches.length&&lower.includes('body'))return 'wood';if(!matches.length&&lower.includes('detail'))return 'detail';return matches.length===1?matches[0]:null;}
const fabricPresets=[['dark','آبی تیره'],['creme','کرم'],['gray','خاکستری']].map(([id,label])=>({source:'fabric:'+id,label,url:'assets/chido/'+id+'-fabric.jpg'}));
const woodColors={oak:[174,130,77],walnut:[95,58,35],black:[44,39,34]},woodLabels={oak:'بلوط روشن',walnut:'گردویی',black:'چوب تیره'},woodImages=new Map();
function woodImage(id){return librarySwatch('wood',id)||'assets/chido/wood-'+id+'.jpg?v=0.16.19';}
const surfaceColors={silver:[186,190,193],brass:[167,128,63],black:[49,51,52],clear:[245,248,247],smoke:[139,151,153],gold:[212,175,55],champagne:[226,204,154],antique:[168,136,68]};
function surfaceImage(id){const key='surface:'+id;if(!woodImages.has(key)){const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d');ctx.fillStyle='rgb('+surfaceColors[id].join(',')+')';ctx.fillRect(0,0,64,64);woodImages.set(key,c.toDataURL('image/jpeg',.8));}return woodImages.get(key);}
function baseMaterialPresets(role){
  if(role==='fabric')return fabricPresets;
  if(role==='metal')return [['silver','نقره‌ای'],['brass','برنجی'],['black','مشکی']].map(([id,label])=>({source:'surface:'+id,label,url:surfaceImage(id)}));
  if(role==='gold')return [['gold','ورق طلا'],['champagne','طلایی شامپاینی'],['antique','طلایی آنتیک']].map(([id,label])=>({source:'surface:'+id,label,url:surfaceImage(id)}));
  if(role==='glass')return [['clear','شفاف روشن'],['smoke','دودی']].map(([id,label])=>({source:'surface:'+id,label,url:surfaceImage(id)}));
  const woods=Object.keys(woodColors).map(id=>({source:'wood:'+id,label:woodLabels[id],url:woodImage(id)}));
  return role==='wood'?woods:[...fabricPresets,...woods];
}
export function materialPresets(role){
  if(!role)return [];
  const cloud=listCloudMaterialFamilies(role).flatMap(f=>f.swatches
    .filter(sw=>!!sw.albedoUrl||sw.colorOnly)
    .map(sw=>({source:'cloud:'+sw.code,label:f.name+' · '+sw.name,url:sw.thumbUrl||sw.albedoUrl||solidColorURL(sw.hexColor)})));
  const overridden=new Set(listCloudMaterialFamilies(role).flatMap(f=>f.swatches.map(sw=>sw.legacySource).filter(Boolean)));
  const fallback=(role==='fabric'||role==='wood'?[]:baseMaterialPresets(role)).filter(p=>!overridden.has(p.source)).map(p=>{const [kind,id]=p.source.split(':');return {...p,url:librarySwatchThumbnail(kind,id)||p.url};});
  return [...cloud,...fallback];
}
function solidColorURL(hex){const c=document.createElement('canvas');c.width=c.height=8;const ctx=c.getContext('2d');ctx.fillStyle=/^#[0-9a-f]{6}$/i.test(hex||'')?hex:'#d6cfc7';ctx.fillRect(0,0,8,8);return c.toDataURL('image/jpeg',1);}
const DEFAULT_SOURCES={fabric:'default:fabric',wood:'default:wood',metal:'surface:black',glass:'surface:smoke',gold:'surface:champagne',detail:'surface:black'};
const DEFAULT_IMAGES={'default:fabric':'assets/library/materials/fabric/legacy-fabric-gray/thumbnail.jpg','default:wood':'assets/library/materials/wood/legacy-wood-walnut/thumbnail.jpg'};
const DEFAULT_COLORS={fabric:'#99928a',wood:'#795737',metal:'#343638',glass:'#89999d',gold:'#b69a68',detail:'#4b4947'};
const validSource=value=>typeof value==='string'&&(Object.hasOwn(DEFAULT_IMAGES,value)||(/^cloud:[a-zA-Z0-9_-]{1,160}$/.test(value))||fabricPresets.some(p=>p.source===value)||Object.keys(woodColors).some(id=>'wood:'+id===value)||Object.keys(surfaceColors).some(id=>'surface:'+id===value)||(/^data:image\/(jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(value)&&value.length<=90000));
export function copyMaterialStyles(styles){const out={};for(const role of SUPPORTED_ROLES){const style=styles?.[role]||(role==='wood'?styles?.body:null);if(validSource(style?.source))out[role]={source:style.source};}return out;}
function sourceURL(source){if(DEFAULT_IMAGES[source])return DEFAULT_IMAGES[source];if(source.startsWith('cloud:'))return getCloudMaterialSwatch(source.slice(6))?.albedoUrl||'';if(source.startsWith('surface:'))return surfaceImage(source.slice(8));if(source.startsWith('wood:'))return woodImage(source.slice(5));const preset=fabricPresets.find(p=>p.source===source);return preset?(librarySwatch('fabric',source.slice(7))||preset.url):source;}
export function roleMaterials(visual){
 const entries=[];visual?.traverse(node=>{if(node.isMesh&&node.geometry?.attributes.uv)for(const m of Array.isArray(node.material)?node.material:[node.material])if(m?.isMeshStandardMaterial||(m?.isMeshBasicMaterial&&m.userData.chido_baked_lighting_v1))entries.push({node,material:m,role:materialRole(m.userData.chido_material_role||m.userData.tripo_prep_role||m.name)});});
 return entries;
}
// Apply the authored model AO to the final color, not only to indirect lighting.
// The 0.15 lift is applied to the AO value before multiplying it with the swatch.
const colorAOStates=new WeakMap();
export function installColorAO(material,texture){
 if(!material||!texture)return;
 const existing=colorAOStates.get(material);
 if(existing){existing.texture=texture;existing.uniform.value=texture;return;}
 const baseCompile=material.onBeforeCompile;
 const baseCacheKey=material.customProgramCacheKey.bind(material);
 const state={texture,uniform:{value:texture}};
 colorAOStates.set(material,state);
 material.aoMap=null;
 material.onBeforeCompile=shader=>{
  baseCompile?.call(material,shader);
  shader.uniforms.chidoColorAO=state.uniform;
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec2 chidoAoUv; varying vec2 vChidoAoUv;').replace('#include <uv_vertex>','#include <uv_vertex>\nvChidoAoUv=chidoAoUv;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D chidoColorAO; varying vec2 vChidoAoUv;').replace('#include <map_fragment>','#include <map_fragment>\ndiffuseColor.rgb *= clamp(texture2D(chidoColorAO,vChidoAoUv).r, 0.0, 1.0);');
 };
 material.customProgramCacheKey=()=>baseCacheKey()+'-chido-color-ao-v1';
 material.needsUpdate=true;
}
const presetTextures=new Map(),bakedRoleStates=new WeakMap(),materialOriginals=new WeakMap(),materialRequests=new WeakMap();
function managedMaterialSource(source){
 if(typeof source!=='string'||source.startsWith('cloud:')||source.startsWith('default:'))return source;
 for(const family of listCloudMaterialFamilies()) {
  const found=family.swatches.find(sw=>sw.legacySource===source&&(sw.albedoUrl||sw.colorOnly));
  if(found)return 'cloud:'+found.code;
 }
 return source;
}
// Default swatches are bundled with the app, not dependent on the account's
// palette or an internet request. Generate a small weave/grain if decoding fails.
function defaultImage(source){
 const c=document.createElement('canvas');c.width=c.height=64;
 const ctx=c.getContext('2d'),im=ctx.createImageData(64,64),wood=source==='default:wood';
 for(let y=0;y<64;y++)for(let x=0;x<64;x++){
  const wave=wood?Math.sin(x*1.45+Math.sin(y*.16)*.65)*9+Math.sin(x*.31)*7:((x+y)%2?3:-3)+Math.sin(x*Math.PI/2)*4+Math.sin(y*Math.PI/2)*4;
  const base=wood?[118,78,48]:[150,144,135];const i=(y*64+x)*4;
  im.data.set([base[0]+wave,base[1]+wave,base[2]+wave,255],i);
 }
 ctx.putImageData(im,0,0);return c;
}
function textureFor(source,role){
 source=managedMaterialSource(source);
 const sw=source.startsWith('cloud:')?getCloudMaterialSwatch(source.slice(6)):null;
 const swatchHash=sw?[sw.fileHash,sw.hexColor,sw.colorOnly,getCloudMaterialFamily(sw.familyCode)?.manifestHash].join(':'):'';
 const key=source+':'+role+':'+swatchHash,shared=!source.startsWith('data:');
 if(shared&&presetTextures.has(key))return presetTextures.get(key);
 const texture=new THREE.Texture();texture.flipY=false;texture.colorSpace=THREE.SRGBColorSpace;
 texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.setScalar(1);texture.anisotropy=4;
 const ready=(async()=>{
   const cloud=source.startsWith('cloud:')?getCloudMaterialSwatch(source.slice(6)):null;
   let url=sourceURL(source),objectUrl=null;
   if(cloud?.colorOnly){url=solidColorURL(cloud.hexColor);}else if(source.startsWith('cloud:')){if(!cloud?.albedoUrl)throw Error('فایل این کالیته در دسترس نیست؛ برای دریافت آن به اینترنت نیاز است.');const blob=await loadTextureBlob(cloud.albedoUrl,cloud.fileHash);objectUrl=URL.createObjectURL(blob);url=objectUrl;}
   try{
     await new Promise((resolve,reject)=>{
       const timeout=setTimeout(()=>reject(Error('بارگذاری تکسچر کامل نشد.')),DEFAULT_IMAGES[source]?3500:30000);
       new THREE.TextureLoader().load(url,loaded=>{clearTimeout(timeout);texture.image=loaded.image;texture.needsUpdate=true;loaded.dispose();resolve();},undefined,error=>{clearTimeout(timeout);reject(error);});
     }).catch(error=>{if(!DEFAULT_IMAGES[source])throw error;texture.image=defaultImage(source);texture.needsUpdate=true;});
     return texture;
   }finally{if(objectUrl)URL.revokeObjectURL(objectUrl);}
 })();
 const entry={texture,ready,shared};ready.catch(()=>{if(presetTextures.get(key)===entry)presetTextures.delete(key);texture.dispose();});
 if(shared)presetTextures.set(key,entry);return entry;
}
const familyPbrCache=new Map();
function familySettings(source){
 source=managedMaterialSource(source);
 const sw=source?.startsWith('cloud:')?getCloudMaterialSwatch(source.slice(6)):null;
 const family=sw&&getCloudMaterialFamily(sw.familyCode);
 if(!family)return null;
 return {normal:null,roughness:null,normalUrl:family.normalUrl,roughnessUrl:family.roughnessUrl,
  normalScale:Math.max(0,Math.min(5,Number(family.normalScale??1))),
  roughnessFactor:Math.max(0,Math.min(1,Number(family.roughnessFactor??.85))),
  metalnessFactor:Math.max(0,Math.min(1,Number(family.metalnessFactor??0))),
  sheenFactor:Math.max(0,Math.min(1,Number(family.sheenFactor??0)))};
}
async function loadFamilyMap(url){
  if(!url)return null;
  if(familyPbrCache.has(url))return familyPbrCache.get(url);
  const request=(async()=>{const blob=await loadTextureBlob(url),blobUrl=URL.createObjectURL(blob);
   try{return await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('PBR texture download timeout')),30000);
    new THREE.TextureLoader().load(blobUrl,t=>{clearTimeout(timer);t.flipY=false;t.colorSpace=THREE.NoColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.needsUpdate=true;resolve(t);},undefined,e=>{clearTimeout(timer);reject(e);});
   });}finally{URL.revokeObjectURL(blobUrl);}
  })();
  familyPbrCache.set(url,request);request.catch(()=>familyPbrCache.delete(url));return request;
}
function applyFamilySurface(material,pbr){
 if(!pbr||!material.isMeshStandardMaterial)return;
 material.roughness=pbr.roughnessFactor;
 material.metalness=pbr.metalnessFactor;
 if(material.isMeshPhysicalMaterial)material.sheen=pbr.sheenFactor;
}
// The GPU may retain the material's old shader uniforms even when onBeforeCompile
// is reassigned. Update the SAME uniform object on every material swatch change.
export function installBakedRoleTexture(material,texture,pbr=null){
 let state=bakedRoleStates.get(material);
 if(!state){
  state={uniform:{value:texture},texture:null,
   normalMap:{value:null},roughnessMap:{value:null},normalStrength:{value:0},roughnessStrength:{value:0}};
  bakedRoleStates.set(material,state);
  const baseCompile=material.onBeforeCompile,baseCacheKey=material.customProgramCacheKey.bind(material);
  material.onBeforeCompile=shader=>{
   baseCompile?.call(material,shader);
   shader.uniforms.chidoRoleMap=state.uniform;
   shader.uniforms.chidoFamilyNormal=state.normalMap;
   shader.uniforms.chidoFamilyRoughness=state.roughnessMap;
   shader.uniforms.chidoFamilyNormalStrength=state.normalStrength;
   shader.uniforms.chidoFamilyRoughnessStrength=state.roughnessStrength;
   shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec2 chidoTileUv; varying vec2 vChidoTileUv;')
    .replace('#include <uv_vertex>','#include <uv_vertex>\nvChidoTileUv=chidoTileUv;');
   shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>','#include <common>\nuniform sampler2D chidoRoleMap; uniform sampler2D chidoFamilyNormal; uniform sampler2D chidoFamilyRoughness; uniform float chidoFamilyNormalStrength; uniform float chidoFamilyRoughnessStrength; varying vec2 vChidoTileUv;')
    .replace('#include <map_fragment>','#include <map_fragment>\ndiffuseColor.rgb *= texture2D(chidoRoleMap,vChidoTileUv).rgb;')
    .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nif(chidoFamilyRoughnessStrength>0.0){roughnessFactor*=mix(1.0,texture2D(chidoFamilyRoughness,vChidoTileUv).g,chidoFamilyRoughnessStrength);}')
    .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\nif(chidoFamilyNormalStrength>0.0){vec3 chidoN=texture2D(chidoFamilyNormal,vChidoTileUv).xyz*2.0-1.0; vec3 chidoDx=dFdx(vViewPosition),chidoDy=dFdy(vViewPosition); vec2 chidoUx=dFdx(vChidoTileUv),chidoUy=dFdy(vChidoTileUv); vec3 chidoT=normalize(chidoDy*chidoUx.y-chidoDx*chidoUy.y); vec3 chidoB=normalize(-chidoDy*chidoUx.x+chidoDx*chidoUy.x); normal=normalize(normal+chidoFamilyNormalStrength*(chidoN.x*chidoT+chidoN.y*chidoB));}');
  };
  material.customProgramCacheKey=()=>baseCacheKey()+'-chido-dual-uv6';
  material.needsUpdate=true;
 }
 const old=state.texture;
 state.texture=texture;state.uniform.value=texture;
 state.normalMap.value=pbr?.normal||null;state.roughnessMap.value=pbr?.roughness||null;
 state.normalStrength.value=pbr?.normal?pbr.normalScale:0;
 state.roughnessStrength.value=pbr?.roughness?1:0;
 material.userData.chidoRoleTexture=texture;
 applyFamilySurface(material,pbr);
 if(old&&old!==texture)old.dispose();
 return state.uniform;
}
function clearBakedRoleTexture(material){
 const state=bakedRoleStates.get(material);
 if(state){
  state.uniform.value=null;state.normalMap.value=null;state.roughnessMap.value=null;state.normalStrength.value=0;state.roughnessStrength.value=0;state.texture?.dispose();
  bakedRoleStates.delete(material);
 }
 delete material.userData.chidoRoleTexture;
}
// One material application path for the palette, saved slots and legacy role records.
function rememberMaterial(m){
 if(!materialOriginals.has(m))materialOriginals.set(m,{
  map:m.map,color:m.color?.clone(),roughness:m.roughness,metalness:m.metalness,sheen:m.sheen,
  onBeforeCompile:m.onBeforeCompile,customProgramCacheKey:m.customProgramCacheKey
 });
 return materialOriginals.get(m);
}
function restoreOriginalMaterial(m){
 const original=materialOriginals.get(m);if(!original)return;
 clearBakedRoleTexture(m);
 if(m.userData.chidoDefaultTile){m.userData.chidoDefaultTile.dispose();delete m.userData.chidoDefaultTile;}
 m.map=original.map;if(original.color&&m.color)m.color.copy(original.color);
 for(const key of ['roughness','metalness','sheen'])if(original[key]!==undefined)m[key]=original[key];
 m.onBeforeCompile=original.onBeforeCompile;m.customProgramCacheKey=original.customProgramCacheKey;
 m.needsUpdate=true;
}
function solidSwatch(source){
 const sw=source.startsWith('cloud:')?getCloudMaterialSwatch(source.slice(6)):null;
 if(sw?.colorOnly)return sw.hexColor||'#D6CFC7';
 if(source.startsWith('surface:')&&surfaceColors[source.slice(8)])return new THREE.Color('rgb('+surfaceColors[source.slice(8)].join(',')+')');
 return null;
}
async function applyMaterialEntries(visual,entries,role,style){
 const unique=[...new Map(entries.map(e=>[e.material,e])).values()];if(!unique.length)return false;
 if(style&&!validSource(style.source))throw Error('تکسچر انتخاب‌شده معتبر نیست.');
 const source=style?managedMaterialSource(style.source):null,solid=source?solidSwatch(source):null;
 if(source&&!solid&&entries.some(e=>!e.node.geometry.getAttribute('chidoTileUv')))
  throw Error('این مدل UV_COLOR استاندارد ندارد؛ فایل مدل باید در استودیو اصلاح شود.');
 const ticket={};for(const {material:m} of unique){rememberMaterial(m);materialRequests.set(m,ticket);}
 const active=m=>!visual.userData.disposed&&materialRequests.get(m)===ticket;
 if(!source){for(const {material:m} of unique)restoreOriginalMaterial(m);return true;}
 const pbr=familySettings(source),entry=solid?null:textureFor(source,role);
 if(entry)await entry.ready;
 let applied=0;
 for(const {material:m,node} of unique){
  if(!active(m))continue;
  const layer=!solid||!!(node.geometry.getAttribute('chidoTileUv')&&(pbr?.normalUrl||pbr?.roughnessUrl));
  // Keep the shader uniform objects alive when swapping swatches; Three can
  // retain an already compiled program. Reset only when leaving the UV2 path.
  if(!layer||!bakedRoleStates.has(m))restoreOriginalMaterial(m);
  else{
   const original=materialOriginals.get(m);
   if(original.color&&m.color)m.color.copy(original.color);
   for(const key of ['roughness','metalness','sheen'])if(original[key]!==undefined)m[key]=original[key];
  }
  // Preserve baked lighting / AO and all authored normal, roughness and metallic maps.
  if(!m.userData.chido_baked_lighting_v1){m.map=null;m.color?.set(0xffffff);}
  if(solid){
   m.color?.set(solid);applyFamilySurface(m,pbr);
   if(layer){
    const white=new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1);white.needsUpdate=true;
    installBakedRoleTexture(m,white,pbr);
   }
  }else{
   const texture=entry.texture.clone();texture.repeat.setScalar(1);texture.needsUpdate=true;
   installBakedRoleTexture(m,texture,pbr);
  }
  m.needsUpdate=true;applied++;
 }
 if(entry&&!entry.shared)entry.texture.dispose();
 // Optional maps never delay or veto the albedo. Late results are ignored after a new selection.
 if(pbr&&applied)for(const [field,url] of [['normal',pbr.normalUrl],['roughness',pbr.roughnessUrl]]){
  if(!url)continue;
  void loadFamilyMap(url).then(texture=>{
   pbr[field]=texture;
   for(const {material:m} of unique)if(active(m)){
    const state=bakedRoleStates.get(m);if(!state)continue;
    if(field==='normal'){state.normalMap.value=texture;state.normalStrength.value=pbr.normalScale;}
    else{state.roughnessMap.value=texture;state.roughnessStrength.value=1;}
   }
  }).catch(error=>console.warn('Optional CHIDO material map unavailable:',field,error));
 }
 return applied>0;
}
export async function applyRoleMaterial(visual,role,style){
 if(!SUPPORTED_ROLES.includes(role))return false;
 return applyMaterialEntries(visual,roleMaterials(visual).filter(e=>e.role===role),role,style);
}
export function disposeRoleMaterials(visual){
 if(!visual)return;visual.userData.disposed=true;
 visual.traverse(node=>{for(const m of Array.isArray(node.material)?node.material:[node.material])if(m){clearBakedRoleTexture(m);m.userData.chidoDefaultTile?.dispose();delete m.userData.chidoDefaultTile;materialOriginals.delete(m);materialRequests.delete(m);}});
}
export function instanceMaterialMap(items){return {version:2,items:items.map(m=>({itemId:m.userData.id,index:m.userData.index,color:'#'+m.material.color.getHexString(),tint:m.userData.tint||null,fabric:m.userData.fabric||null,materialStyles:copyMaterialStyles(m.userData.materialStyles)}))};}
export async function applyInstanceMaterialMap(studio,map){
 let count=0;
 for(const mesh of [...studio.items]){
  const spec=map.items?.find(s=>s.itemId===mesh.userData.id&&s.index===mesh.userData.index);if(!spec)continue;
  if(mesh.userData.loadPromise)await mesh.userData.loadPromise;if(mesh.userData.disposed||!studio.items.includes(mesh))continue;
  const styles=copyMaterialStyles(spec.materialStyles);
  if(spec.tint)studio.tintItem(mesh,spec.tint);
  const visual=mesh.getObjectByName('imported-visual'),roles=new Set(roleMaterials(visual).map(e=>e.role));
  for(const role of SUPPORTED_ROLES)if(roles.has(role)&&(styles[role]||mesh.userData.materialStyles?.[role]))await studio.setMaterialStyle(role,styles[role]||null,mesh);
  if(spec.fabric&&!styles.fabric)studio.setSofaFabric(spec.fabric,mesh);
  count++;
 }studio.changed();return count;
}
export async function materialImage(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024)throw Error('یک عکس JPG، WebP یا PNG با حجم کمتر از ۱۲ مگابایت انتخاب کن.');
 const image=await createImageBitmap(file);try{const c=document.createElement('canvas');let data;for(const side of [512,256,128]){const scale=Math.min(1,side/Math.max(image.width,image.height));c.width=Math.max(1,Math.round(image.width*scale));c.height=Math.max(1,Math.round(image.height*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);data=c.toDataURL('image/jpeg',.76);if(data.length<=90000)return {source:data};}throw Error('سبک‌سازی تصویر ممکن نشد.');}finally{image.close();}
}


// Exact GLB material slots, independent of high-level Fabric/Wood/Metal roles.
// A named material stays one slot across multiple child meshes; different
// Blender material names remain independent even when their roles match.
export function modelMaterialSlots(visual){
 const slots=[],byKey=new Map();
 visual?.traverse(node=>{
  if(!node.isMesh||!node.geometry?.attributes?.uv||node.userData?.chidoCollider||
    node.userData?.collisionProxy||node.userData?.chidoBakedShadow)return;
  const materials=Array.isArray(node.material)?node.material:[node.material];
  materials.forEach((material,index)=>{
   if(!material||(!material.isMeshStandardMaterial&&!material.isMeshPhysicalMaterial&&!(material.isMeshBasicMaterial&&material.userData.chido_baked_lighting_v1)))return;
   const name=String(material.name||'').trim();
   const key=name?'name:'+name:'unnamed:'+((materialOriginals.get(material)?.map||material.map)?.uuid||material.uuid);
   let slot=byKey.get(key);
   if(!slot){
    const inferred=materialRole(material.userData?.chido_material_role||material.userData?.tripo_prep_role||name);
    slot={id:slots.length,key,name:name||'متریال '+(slots.length+1),
      role:inferred&&MATERIAL_ROLES.includes(inferred)?inferred:null,entries:[]};
    slots.push(slot);byKey.set(key,slot);
   }
   slot.entries.push({node,material,index});
  });
 });
 return slots;
}
export async function applyMaterialSlot(visual,index,style){
 const slot=modelMaterialSlots(visual)[index];if(!slot)return false;
 return applyMaterialEntries(visual,slot.entries,slot.role,style);
}

// Initial finish is implicit: saved slots/roles and explicit tint always win.
// Use authored UV_COLOR when present; a UV0-only material retains its existing
// map (e.g. baked AO), receiving a neutral color if a fresh tile cannot be used.
export async function applyInitialMaterials(visual,data={},fallbackRole=null){
 if(!visual||data.disposed||data.tint)return;
 const slots=modelMaterialSlots(visual);
 await Promise.all(slots.map(async slot=>{
  const role=slot.role||materialRole(slot.name)||fallbackRole;
  if(!DEFAULT_SOURCES[role]||data.materialSlotStyles?.[slot.id]||data.materialStyles?.[role]||(role==='fabric'&&data.fabric))return;
  // Unknown authored materials with a genuine color/map are not recolored.
  const entries=slot.entries.filter(({material:m})=>slot.role||materialRole(slot.name)||(!m.map&&m.color&&m.color.r>.83&&m.color.g>.83&&m.color.b>.83&&!m.transparent&&(m.transmission||0)===0&&(!m.emissive||m.emissive.getHex()===0)));
  if(!entries.length)return;
  const source=DEFAULT_SOURCES[role],layered=entries.filter(({node})=>node.geometry.getAttribute('chidoTileUv')||!DEFAULT_IMAGES[source]);
  const plain=entries.filter(e=>!layered.includes(e));
  for(const {material:mat,node} of plain){
   if(!mat.color)continue;
   const ticket={};rememberMaterial(mat);materialRequests.set(mat,ticket);
   // UV0-only meshes without a native texture can still receive the default tile.
   if(!mat.map&&node.geometry.getAttribute('uv')&&!mat.userData.chido_baked_lighting_v1){
    const entry=textureFor(source,role);
    try{await entry.ready;if(data.disposed||materialRequests.get(mat)!==ticket)continue;
     const tile=entry.texture.clone();tile.channel=0;tile.needsUpdate=true;mat.map=tile;mat.userData.chidoDefaultTile=tile;mat.color.set(0xffffff);mat.needsUpdate=true;continue;
    }catch{}
   }
   if(!data.disposed&&materialRequests.get(mat)===ticket){mat.color.set(DEFAULT_COLORS[role]);mat.needsUpdate=true;}
  }
  if(layered.length)try{await applyMaterialEntries(visual,layered,role,{source});}
  catch(error){if(!data.disposed)console.warn('Default material could not be applied:',role,error);}
 }));
}
