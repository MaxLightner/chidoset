import * as THREE from './vendor/three.module.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {getCloudProduct,listCloudMaterialFamilies} from './cloud-product-registry.js';
import {materialRole,installColorAO,applyRoleMaterial} from './material-roles.js?v=20261213cache23';
import {loadModelBytes,modelCacheKey} from './model-asset-cache.js?v=20261213cache23';

// All units are metres. Native Blender GLB dimensions and rotation are preserved.
export const IMPORTED_MODELS=Object.freeze({
 32:{file:'mani--maniset--tak--e3585876.glb',yaw:0,kind:'sofa'},
 1000:{file:'SheenChair.glb',yaw:0,kind:'chair'},
 22:{file:'sofaA1.glb',yaw:0,kind:'sofa'},
 23:{file:'SofaC1.glb',yaw:0,kind:'sofa'},
 24:{file:'sofab1.glb',yaw:0,kind:'sofa'},
 25:{file:'desks2.glb',yaw:0,kind:'table'},
 26:{file:'desks1.glb',yaw:0,kind:'table'},
 27:{file:'minidesk1.glb',yaw:0,kind:'glass-table'},
 28:{file:'lamp1.glb',yaw:0,kind:'table-lamp'},
 29:{file:'Lamp2.glb',yaw:0,kind:'floor-lamp'},
 30:{file:'decor1.glb',yaw:0,kind:'candles'},
 31:{file:'rug.glb',yaw:0,kind:'rug'}
});
const loader=new GLTFLoader();
const cache=new Map();
export const SOFA_FABRICS=Object.freeze([
 {id:'dark',label:'آبی تیره',file:'dark-fabric.jpg'},
 {id:'creme',label:'کرم',file:'creme-fabric.jpg'},
 {id:'gray',label:'خاکستری',file:'gray-fabric.jpg'}
]);
// No product-specific texture or AO override. Legacy API only forwards explicit user choices.
export function configureSofaTexture(texture){texture.flipY=false;return texture;}
export async function preloadSofaTextures(){return;}
export async function applySofaFabric(model,id){if(!id)return false;const source='fabric:'+id;const sw=listCloudMaterialFamilies('fabric').flatMap(f=>f.swatches).find(x=>x.legacySource===source&&(x.albedoUrl||x.colorOnly));return sw?applyRoleMaterial(model,'fabric',{source:'cloud:'+sw.code}):false;}
export const isImportedModel=index=>Object.hasOwn(IMPORTED_MODELS,index)||!!getCloudProduct(index);
export const isImportedLight=index=>index===28||index===29;
export const isImportedNoShadow=()=>false;
function source(file,onProgress){
 const key=modelCacheKey(file.startsWith('https://')?file:new URL('./assets/chido/'+file+'?v=0.16.17',import.meta.url).href);
 let entry=cache.get(key);
 if(!entry){
  entry={listeners:new Set(),progress:null,promise:null};
  if(onProgress)entry.listeners.add(onProgress);
  const notify=state=>{entry.progress=state;for(const listener of entry.listeners)try{listener(state);}catch(error){console.warn('GLB progress listener failed',error);}};
  const url=file.startsWith('https://')?file:new URL('./assets/chido/'+file+'?v=0.16.17',import.meta.url).href;
  entry.promise=loadModelBytes(url,notify).then(bytes=>loader.parseAsync(bytes,new URL('.',url).href)).then(gltf=>{entry.ready=true;notify({loaded:entry.progress?.total||entry.progress?.loaded||1,total:entry.progress?.total||entry.progress?.loaded||1,progress:1,fromCache:!!entry.progress?.fromCache});entry.listeners.clear();return gltf;}).catch(error=>{cache.delete(key);throw error;});
  cache.set(key,entry);
 }else if(onProgress){
  if(entry.ready)onProgress({...entry.progress,fromCache:true});else{entry.listeners.add(onProgress);if(entry.progress)onProgress(entry.progress);}
 }
 return entry.promise;
}
export function markBakedRoleMaterials(materials,hasPhysicalColorUV){
 if(!hasPhysicalColorUV)return;
 for(const material of materials||[]){
  if(material?.isMeshBasicMaterial&&material.userData?.tripo_prep_role&&materialRole(material.userData.tripo_prep_role))material.userData.chido_baked_lighting_v1=true;
 }
}
// The grayscale baked AO exported as Unlit baseColor is NOT the user's color.
export function normalizeBakedAO(material,hasColorUV){
 if(!hasColorUV||!material?.isMeshBasicMaterial||!material.map||!materialRole(material.userData?.chido_material_role||material.userData?.tripo_prep_role))return material;
 const mask=material.map.clone();mask.colorSpace=THREE.NoColorSpace;mask.channel=0;mask.wrapS=mask.wrapT=THREE.ClampToEdgeWrapping;mask.needsUpdate=true;
 const role=materialRole(material.userData.chido_material_role||material.userData.tripo_prep_role);
 const pbr=new THREE.MeshStandardMaterial({name:material.name,color:0xffffff,map:null,metalness:0,roughness:role==='wood'?.58:.88,side:material.side,transparent:material.transparent,opacity:material.opacity,alphaTest:material.alphaTest,depthWrite:material.depthWrite});
 pbr.userData={...material.userData,chido_baked_ao_v1:true};
 installColorAO(pbr,mask);
 material.dispose();return pbr;
}
// Interpret the supplied opacity mask; never subtract, multiply or invert it.
export function applyBakedShadowAlpha(material){
 if(!material)return;
 material.depthWrite=false;material.toneMapped=false;material.transparent=true;material.needsUpdate=true;
}
export function isCollisionHelper(object){
 return !!(object?.userData?.tripo_prep_collision||object?.userData?.chidoCollider||String(object?.userData?.chido_component_role||'').toUpperCase()==='COLLISION'||/(^|[_\\s.\\-])(collision|collider|coll)([_\\s.\\-]|$)/i.test(object?.name||''));
}
export function configureMeshes(model,index){
 model.traverse(object=>{
  if(!object.isMesh)return;
  // The original material maps, transmission, alpha and PBR values remain intact.
  object.castShadow=false;object.receiveShadow=false;
  object.geometry=object.geometry.clone();
  if(Array.isArray(object.material))object.material=object.material.map(m=>m.clone());
  else if(object.material)object.material=object.material.clone();
  if(isCollisionHelper(object)){
   object.visible=false;object.layers.set(1);object.userData.chidoCollider=true;
   object.castShadow=false;object.receiveShadow=false;return;
  }
  const list=Array.isArray(object.material)?object.material:[object.material];
  const shadow=object.userData.tripo_prep_contact_shadow||object.userData.chidoBakedShadow||String(object.userData.chido_component_role||'').toUpperCase()==='SHADOW'||/^CHIDO_SHADOW_PLANE(?:\.\d+)?$/i.test(object.name);
  if(shadow){
   object.userData.chidoBakedShadow=true;object.renderOrder=-1;
   const prior=list[0],encoding=object.userData.chido_shadow_encoding||prior?.userData?.chido_shadow_encoding;
   const jpegMask=encoding==='jpeg-opacity-linear-v1'||(/^CHIDO_SHADOW_PLANE(?:\.\d+)?$/i.test(object.name)&&prior?.map&&!prior.transparent);
   if(jpegMask&&prior?.map){
    const mask=prior.map.clone();mask.colorSpace=THREE.NoColorSpace;mask.channel=prior.map.channel;mask.needsUpdate=true;
    object.material=new THREE.MeshBasicMaterial({name:'Shadow',color:0x000000,alphaMap:mask,transparent:true,opacity:1,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
    prior.dispose();
   }else if(prior){applyBakedShadowAlpha(prior);}
   return;
  }
  // glTF TEXCOORD_0/1 are uv/uv1 in the pinned THREE GLTFLoader.
  // Alias the existing UV attributes for shaders; never change their coordinates.
  const uv0=object.geometry.getAttribute('uv'),uv1=object.geometry.getAttribute('uv1');
  if(uv0)object.geometry.setAttribute('chidoAoUv',uv0);
  if(uv1)object.geometry.setAttribute('chidoTileUv',uv1);
  const convert=m=>normalizeBakedAO(m,!!uv1);
  if(Array.isArray(object.material))object.material=object.material.map(convert);
  else object.material=convert(object.material);
  const materials=Array.isArray(object.material)?object.material:[object.material];
  for(const material of materials){
   if(!material)continue;
   material.userData.nativeEmissive=material.emissive?.clone();
   material.userData.nativeEmissiveIntensity=material.emissiveIntensity??0;
   if(material.transparent || (material.transmission??0)>0){
    material.depthWrite=false;
    material.needsUpdate=true;
   }
  }
 });
}
export function createImportedModel(index,size,fabric='dark'){
 const uploaded=getCloudProduct(index);
 const spec=uploaded?{file:uploaded.asset_url,yaw:0,kind:'uploaded'}:IMPORTED_MODELS[index];
 if(!spec)throw Error('Unknown GLB catalog index '+index);
 // Invisible 12-triangle mesh also serves as the simple collision/picking proxy.
 // A larger invisible hit target makes the slim standing lamp easy to select
 // without changing its true dimensions or its floor collision footprint.
 const pickSize=size;
 const proxy=new THREE.Mesh(new THREE.BoxGeometry(...pickSize),
  new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,depthWrite:false}));
 proxy.name='chido-model-'+spec.file;
 // Ray-picking layer 1 only. Default color/depth/normal/AO/shadow cameras
 // render layer 0, so the proxy contributes to none of those passes.
 proxy.layers.set(1);proxy.castShadow=false;proxy.receiveShadow=false;
 proxy.userData.imported=true;
 proxy.userData.collisionProxy=proxy;
 proxy.userData.assetSource=spec.file;

 proxy.userData.retryModelLoad=()=>{
  if(proxy.userData.disposed||proxy.userData.modelLoaded||proxy.userData.loadingModel)return proxy.userData.loadPromise;
  const file=getCloudProduct(index)?.asset_url||spec.file;proxy.userData.assetSource=file;delete proxy.userData.loadError;proxy.userData.loadingModel=true;
  proxy.userData.loadStartedAt=performance.now();
 proxy.userData.loadPromise=source(file,state=>{proxy.userData.loadProgress=state;proxy.userData.onLoadProgress?.(state);}).then(gltf=>{
  if(proxy.userData.disposed)return;
  const visual=gltf.scene.clone(true);
  configureMeshes(visual,index);
  // Do not include the intentionally padded shadow plane in model bounds.
  const bakedShadows=[];
  visual.traverse(node=>{if(node.userData.chidoBakedShadow){bakedShadows.push(node);node.visible=false;}});
  const helpers=[];visual.traverse(node=>{if(node.userData.chidoBakedShadow||node.userData.chidoCollider)helpers.push([node,node.parent]);});
  for(const [node,parent] of helpers)parent.remove(node);


  visual.updateMatrixWorld(true);
  let box=new THREE.Box3().setFromObject(visual);
  const center=box.getCenter(new THREE.Vector3());
  visual.position.x-=center.x;
  visual.position.z-=center.z;
  visual.position.y-=box.min.y+size[1]/2;
  visual.name='imported-visual';
  // The packed shadow plane belongs in the visual scene. Authored collision
  // meshes do not: temporarily measure them and discard their draw resources.
  const colliders=helpers.filter(([node])=>node.userData.chidoCollider);
  for(const [node,parent] of colliders){
   parent.add(node);
   visual.updateMatrixWorld(true);
   const cb=new THREE.Box3().setFromObject(node);
   if(!cb.isEmpty())proxy.userData.authoredCollisionSize=cb.getSize(new THREE.Vector3()).toArray();
   parent.remove(node);
   node.traverse(part=>{part.geometry?.dispose();const mats=part.material?(Array.isArray(part.material)?part.material:[part.material]):[];for(const mat of mats)mat.dispose();});
  }
  for(const [node,parent] of helpers)if(node.userData.chidoBakedShadow)parent.add(node);
  proxy.add(visual);
  for(const shadow of bakedShadows)shadow.visible=true;


  proxy.userData.modelLoaded=true;proxy.userData.loadDurationMs=performance.now()-proxy.userData.loadStartedAt;
  return proxy.userData.onModelReady?.();
 }).catch(error=>{
  if(proxy.userData.disposed)return;
  proxy.userData.loadError=String(error?.message||error);
  proxy.material.opacity=0;
  proxy.material.color.set('#cf654b');
  proxy.userData.onModelError?.(error);
 }).finally(()=>{proxy.userData.loadingModel=false;});
  return proxy.userData.loadPromise;
 };
 proxy.userData.retryModelLoad();
 return proxy;
}
