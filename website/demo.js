import * as THREE from '../vendor/three.module.js';
import {GLTFLoader} from '../vendor/GLTFLoader.js';
import {configureMeshes} from '../imported-models.js';
import {modelMaterialSlots,applyMaterialSlot,disposeRoleMaterials,ROLE_LABELS,materialPresets} from '../material-roles.js?v=20261214sync28';
import {acceptAssetLibrary} from '../asset-library.js?v=0.16.23';
import {CATALOG} from '../catalog-data.js';
import {publicModels,publicSwatches,demoLayouts,demoRecipe,numberedSlots} from './demo-domain.mjs?v=20261215b';
const $=id=>document.getElementById(id);
const view=$('view'),status=$('status'),products=$('products'),layouts=$('layouts'),objects=$('objects'),colorways=$('colorways');
const message=text=>status.textContent=text;
const loader=new GLTFLoader();
let renderer,scene,camera,root,floor,models=new Map(),swatchDoc,parts=[],selection=0,activeSlot=null,serial=0,busy=false;
let target=new THREE.Vector3(),yaw=.8,pitch=.55,distance=5,baseDistance=5;
const labels={dark:'آبی تیره',creme:'کرم',gray:'خاکستری',oak:'بلوط روشن',walnut:'گردویی',black:'چوب تیره'};
const opt=(value,label)=>new Option(label,value);
function render(){
 if(!renderer)return;
 const c=Math.cos(pitch);
 camera.position.copy(target).add(new THREE.Vector3(Math.sin(yaw)*c,Math.sin(pitch),Math.cos(yaw)*c).multiplyScalar(distance));
 camera.lookAt(target);renderer.render(scene,camera);
}
function resize(){if(!renderer)return;const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();render();}
function zoom(scale){distance=THREE.MathUtils.clamp(distance*scale,baseDistance*.32,baseDistance*3.2);render();}
function resetCamera(){yaw=.8;pitch=.55;distance=baseDistance;render();}
function setup(){
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
 renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
 renderer.domElement.setAttribute('aria-label','مدل سه‌بعدی؛ با کشیدن زاویه دید را تغییر دهید');
 view.prepend(renderer.domElement);
 scene=new THREE.Scene();scene.background=new THREE.Color('#e9e8e1');camera=new THREE.PerspectiveCamera(42,1,.02,150);
 scene.add(new THREE.HemisphereLight(0xffffff,0xb9ad99,2.1));
 for(const [p,n] of [[[4,7,5],2.1],[[-5,4,-3],1.2]]){const l=new THREE.DirectionalLight(0xfff8ee,n);l.position.set(...p);scene.add(l);}
 floor=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshStandardMaterial({color:0xe4e1d9,roughness:1}));
 floor.rotation.x=-Math.PI/2;floor.position.y=-.012;scene.add(floor);
 root=new THREE.Group();scene.add(root);
 new ResizeObserver(resize).observe(view);resize();
 const canvas=renderer.domElement,points=new Map();let moved=false;
 canvas.addEventListener('pointerdown',e=>{if(!points.size)moved=false;points.set(e.pointerId,{x:e.clientX,y:e.clientY});canvas.setPointerCapture(e.pointerId);});
 canvas.addEventListener('pointermove',e=>{
  if(!points.has(e.pointerId))return;
  const before=points.get(e.pointerId),dx=e.clientX-before.x,dy=e.clientY-before.y;
  if(Math.abs(dx)+Math.abs(dy)>1)moved=true;
  if(points.size===2){const other=[...points.entries()].find(([id])=>id!==e.pointerId)[1];const a=Math.hypot(before.x-other.x,before.y-other.y),b=Math.hypot(e.clientX-other.x,e.clientY-other.y);if(a>5&&b>5)zoom(a/b);}
  else if(points.size===1){yaw-=dx*.009;pitch=THREE.MathUtils.clamp(pitch+dy*.008,.08,1.45);render();}
  points.set(e.pointerId,{x:e.clientX,y:e.clientY});
 });
 canvas.addEventListener('pointerup',e=>{
  if(points.size===1&&!moved&&!busy){const r=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),camera);
   const hit=ray.intersectObjects(parts.map(p=>p.visual),true).find(h=>!h.object.userData.chidoBakedShadow&&!h.object.userData.chidoCollider);
   if(hit){let node=hit.object;while(node&&!parts.some(p=>p.visual===node))node=node.parent;const i=parts.findIndex(p=>p.visual===node);if(i>=0){objects.value=String(i);selectObject(i);}}
  }
  points.delete(e.pointerId);
 });
 for(const name of ['pointercancel','lostpointercapture'])canvas.addEventListener(name,e=>points.delete(e.pointerId));
 canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(e.deltaY*.001));},{passive:false});
 $('zoom-in').onclick=()=>zoom(.83);$('zoom-out').onclick=()=>zoom(1.2);$('reset-camera').onclick=resetCamera;
}
function bounds(visual){
 visual.updateMatrixWorld(true);const box=new THREE.Box3();
 visual.traverse(o=>{if(o.isMesh&&o.visible&&!o.userData.chidoCollider&&!o.userData.chidoBakedShadow){o.geometry.computeBoundingBox();box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));}});
 return box;
}
function release(visual){
 disposeRoleMaterials(visual.userData.demoVisual||visual);const textures=new Set(),materials=new Set(),geometries=new Set();
 visual.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(m){materials.add(m);for(const v of Object.values(m))if(v?.isTexture)textures.add(v);}});
 for(const m of materials)m.dispose();for(const g of geometries)g.dispose();for(const t of textures)t.dispose();
}
function clearScene(){for(const p of parts){root.remove(p.visual);release(p.visual);}parts=[];objects.replaceChildren();objects.disabled=true;colorways.disabled=true;$('slots').replaceChildren();$('swatches').replaceChildren();activeSlot=null;render();}
function title(index){return index===32?'مبل تک‌نفره نمونه':CATALOG[index]?.name||models.get(index)?.name||'محصول';}
async function replaceScene(recipe){
 const ticket=++serial;busy=true;clearScene();colorways.value='';message('در حال دریافت مدل‌های سه‌بعدی…');
 const loaded=[];
 try{
  for(const p of recipe){
   if(ticket!==serial)break;
   const asset=models.get(p.index);if(!asset)continue;
   const gltf=await loader.loadAsync(new URL(asset.files.glb,document.baseURI).href);
   const visual=gltf.scene;
   if(ticket!==serial){release(visual);break;}
   configureMeshes(visual,p.index);
   const b=bounds(visual);if(b.isEmpty()){release(visual);throw Error('مدل معتبر نیست');}
   const c=b.getCenter(new THREE.Vector3());
   const group=new THREE.Group();group.add(visual);visual.position.x-=c.x;visual.position.y-=b.min.y;visual.position.z-=c.z;
   group.position.set(p.x||0,0,p.z||0);group.rotation.y=p.rotation||0;
   // The visual remains the material-selection root. Group carries the fixed layout transform.
   group.userData.demoVisual=visual;loaded.push({index:p.index,visual:group,materials:visual});
  }
  if(ticket!==serial){for(const p of loaded)release(p.visual);return;}
  if(!loaded.length)throw Error('مدل نمونه‌ای برای نمایش موجود نیست.');
  parts=loaded;for(const p of parts)root.add(p.visual);
  root.updateMatrixWorld(true);const b=bounds(root),size=b.getSize(new THREE.Vector3());
  b.getCenter(target);target.y=Math.max(.3,target.y);
  const halfV=THREE.MathUtils.degToRad(camera.fov/2),halfH=Math.atan(Math.tan(halfV)*camera.aspect);
  baseDistance=Math.max(1.5,size.length()*.58/Math.tan(Math.min(halfV,halfH)));resetCamera();
  objects.replaceChildren(...parts.map((p,i)=>opt(String(i),title(p.index)+(parts.filter(q=>q.index===p.index).length>1?' '+(i+1):''))));
  objects.disabled=false;colorways.disabled=false;selection=0;selectObject(0);message('مدل آماده است؛ قطعه و متریال را انتخاب کنید.');
 }catch(e){if(ticket===serial){for(const p of loaded){root.remove(p.visual);release(p.visual);}parts=[];message('دریافت مدل کامل نشد. دوباره یک محصول یا چیدمان انتخاب کنید.');render();}else for(const p of loaded)release(p.visual);}
 finally{if(ticket===serial)busy=false;}
}
function slotsFor(part){return numberedSlots(modelMaterialSlots(part.materials).filter(s=>s.role),ROLE_LABELS);}
function selectObject(i){
 selection=i;activeSlot=null;$('slots').replaceChildren();$('swatches').replaceChildren();
 const part=parts[i];if(!part)return;
 const slots=slotsFor(part);
 for(const slot of slots){const b=document.createElement('button');b.type='button';b.textContent=slot.label;b.title=slot.name;b.setAttribute('aria-pressed','false');b.onclick=()=>showSwatches(slot,b);$('slots').append(b);}
 if(slots.length)$('slots').firstElementChild.click();else {const note=document.createElement('span');note.textContent='این قطعه متریال قابل تعویض ندارد.';$('slots').append(note);}
}
function choices(role){
 if(role==='fabric'||role==='wood')return publicSwatches(swatchDoc,role).map(s=>({source:role+':'+s.name,label:labels[s.name]||s.name,url:s.files.thumbnail||s.files.color}));
 return materialPresets(role);
}
function showSwatches(slot,button){
 activeSlot=slot.id;
 for(const b of $('slots').children)b.setAttribute('aria-pressed',String(b===button));
 $('swatches').replaceChildren();
 const reset=document.createElement('button');reset.type='button';reset.textContent='اصلی';reset.onclick=()=>change(slot,null,reset);$('swatches').append(reset);
 for(const choice of choices(slot.role)){
  const b=document.createElement('button');b.type='button';b.setAttribute('aria-pressed','false');
  const img=document.createElement('img');img.src=choice.url;img.alt='';b.append(img,document.createTextNode(choice.label));b.onclick=()=>change(slot,choice.source,b);$('swatches').append(b);
 }
}
async function change(slot,source,button){
 const part=parts[selection],ticket=serial;if(!part||busy)return;
 try{const ok=await applyMaterialSlot(part.materials,slot.id,source?{source}:null);if(ticket!==serial||part!==parts[selection])return;if(ok){for(const b of $('swatches').children)b.setAttribute('aria-pressed',String(b===button));render();message('متریال تغییر کرد.');}else message('این متریال قابل تغییر نیست.');}catch(e){if(ticket===serial)message(e.message||'بارگذاری کالیته ناموفق بود.');}
}
const colorPresets={warm:{fabric:'fabric:creme',wood:'wood:walnut'},cool:{fabric:'fabric:dark',wood:'wood:oak'},neutral:{fabric:'fabric:gray',wood:'wood:black'}};
colorways.onchange=async()=>{
 const key=colorways.value,ticket=serial;if(!key||busy)return;
 let applied=0,failed=0;
 const jobs=[];for(const part of parts)for(const slot of slotsFor(part)){const source=colorPresets[key]?.[slot.role];if(key!=='original'&&!source)continue;jobs.push(applyMaterialSlot(part.materials,slot.id,source?{source}:null).then(ok=>{if(ok)applied++;else failed++;}).catch(()=>failed++));}
 await Promise.all(jobs);if(ticket!==serial)return;render();message(failed?'رنگ‌بندی اعمال شد؛ بعضی متریال‌ها به UV استاندارد نیاز دارند.':applied?'رنگ‌بندی اعمال شد.':'متریال سازگار پیدا نشد.');
};
objects.onchange=()=>selectObject(Number(objects.value));
products.onchange=()=>{if(!products.value)return;layouts.value='';void replaceScene([{index:Number(products.value),x:0,z:0,rotation:0}]);};
layouts.onchange=()=>{if(!layouts.value)return;products.value='';void replaceScene(demoRecipe(layouts.value,models));};
async function init(){
 try{
  setup();const res=await fetch(new URL('assets/library/index.json',document.baseURI),{cache:'no-cache'});if(!res.ok)throw Error('کتابخانه در دسترس نیست');
  swatchDoc=await res.json();acceptAssetLibrary(swatchDoc);
  models=new Map(publicModels(swatchDoc).map(x=>[x.catalog_index,x]));
  if(!models.size)throw Error('مدل عمومی در دسترس نیست');
  products.append(...[...models.keys()].map(i=>opt(String(i),title(i))));
  layouts.append(...demoLayouts().map(x=>opt(x.id,x.title)));
  products.disabled=false;layouts.disabled=false;
  products.value=String(models.has(32)?32:models.keys().next().value);products.onchange();
 }catch(e){message('دمو در دسترس نیست: '+(e.message||'مرورگر از نمایش سه‌بعدی پشتیبانی نمی‌کند.'));}
}
void init();
