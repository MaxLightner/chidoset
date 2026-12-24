import * as THREE from './vendor/three.module.js';
import {isFloorSolid,footprintsOverlap,nearestFreeFootprint} from './collision.js?v=0.16.16';
import {constrainFurnitureToRoom} from './room-plan.js?v=0.18.13';
import {getCloudProduct} from './cloud-product-registry.js';
import {CATALOG} from './catalog-data.js?v=0.16.16';
export const MAX_SCENE_ITEMS=64;
export function slots(items=[]){const count=new Map();return items.map(x=>{const index=Number(x.index??x.catalog_index),n=(count.get(index)||0)+1;count.set(index,n);return {...x,index,slot:x.setSlot||x.slot||index+':'+n};});}
// One effective default per set and kind. A newer explicit selection wins,
 // including on devices that still have older default markers in their cached catalog.
const newest=(a,b)=>String(a.id).localeCompare(String(b.id));
export function defaultLayout(set){return [...(set.layouts||[])].filter(l=>l.status!=='archived'&&Array.isArray(l.scene_state?.items)&&(l.scene_state.items.length||exactLayout(l.scene_state))).sort((a,b)=>Number(!!b.scene_state.defaultSetLayout)-Number(!!a.scene_state.defaultSetLayout)||(Number(b.scene_state.defaultSelectedAt||b.scene_state.presetUpdatedAt)||0)-(Number(a.scene_state.defaultSelectedAt||a.scene_state.presetUpdatedAt)||0)||newest(a,b))[0]||null;}
export function defaultColorway(set){return [...(set.colorways||[])].filter(c=>c.status!=='archived'&&c.material_map).sort((a,b)=>Number(!!b.material_map.defaultSetColorway)-Number(!!a.material_map.defaultSetColorway)||(Number(b.material_map.defaultSelectedAt||b.material_map.presetUpdatedAt)||0)-(Number(a.material_map.defaultSelectedAt||a.material_map.presetUpdatedAt)||0)||newest(a,b))[0]||null;}
const angleDelta=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
export function equivalentLayout(a,b,distance=.30,angle=Math.PI/9){
 const valid=x=>Array.isArray(x?.items)&&x.items.length&&x.items.every(p=>Number.isFinite(Number(p.index))&&Array.isArray(p.position)&&p.position.length===3&&p.position.every(Number.isFinite)&&Number.isFinite(p.rotation));
 if(!valid(a)||!valid(b)||a.items.length!==b.items.length)return false;
 const left=slots(a.items),right=slots(b.items);
 // Ignore whole-set translation and rotation; compare relative positions and headings.
 // Match equal models by position, not insertion order (two identical chairs can swap).
 const centerOf=arr=>[arr.reduce((v,p)=>v+p.position[0],0)/arr.length,arr.reduce((v,p)=>v+p.position[2],0)/arr.length];
 const [ax,az]=centerOf(left),[bx,bz]=centerOf(right);
 const anchor=left[0],candidates=right.filter(p=>p.index===anchor.index).map(p=>angleDelta(p.rotation,anchor.rotation));
 // Include the best-fit angle from centered positions, in addition to headings.
 for(const p of left){const x=p.position[0]-ax,z=p.position[2]-az;if(Math.hypot(x,z)<.1)continue;for(const q of right.filter(q=>q.index===p.index)){const u=q.position[0]-bx,v=q.position[2]-bz;if(Math.hypot(u,v)>.1)candidates.push(angleDelta(Math.atan2(-v,u),Math.atan2(-z,x)));}}
 for(const yaw of candidates){const c=Math.cos(yaw),s=Math.sin(yaw),edges=left.map(p=>{const x=p.position[0]-ax,z=p.position[2]-az;return right.map((q,j)=>q.index===p.index&&Math.hypot(c*x+s*z-(q.position[0]-bx),-s*x+c*z-(q.position[2]-bz))<=distance&&Math.abs(p.position[1]-q.position[1])<=distance&&Math.abs(angleDelta(p.rotation+yaw,q.rotation))<=angle?j:-1).filter(j=>j>=0);});
  const assigned=new Map();const match=(i,seen)=>{for(const j of edges[i]){if(seen.has(j))continue;seen.add(j);if(!assigned.has(j)||match(assigned.get(j),seen)){assigned.set(j,i);return true;}}return false;};
  if(edges.every((_,i)=>match(i,new Set())))return true;
 }return false;
}
function canonicalColor(value){if(Array.isArray(value))return value.map(canonicalColor);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().filter(k=>!['defaultSetColorway','defaultSelectedAt','presetUpdatedAt','updated_at'].includes(k)).map(k=>[k,canonicalColor(value[k])]));return value;}
export function equivalentColorway(a,b){const normalize=m=>{if(!Array.isArray(m?.items))return canonicalColor(m);return canonicalColor({version:m.version,items:[...m.items].sort((a,b)=>String(a.slot||a.index).localeCompare(String(b.slot||b.index)))});};return JSON.stringify(normalize(a))===JSON.stringify(normalize(b));}
export function controllerInstance(studio,id){
 const controller=studio?.setControllers?.get(id);
 return controller?.userData?.setId?{id,setId:controller.userData.setId,members:members(studio,id)}:null;
}
const exactLayout=state=>state?.setPresetVersion>=3&&state.referenceFrame==='set-controller'&&state.setControllers?.length===1&&Array.isArray(state.items);
export function restoreControllerPose(state){
 if(!exactLayout(state))return state;
 const frame=state.setControllers[0],p=frame.position,yaw=frame.yaw||0,c=Math.cos(yaw),s=Math.sin(yaw);
 return {...state,items:state.items.map(i=>{
  const [x,y,z]=i.position;
  return {...i,setInstanceId:frame.id,setId:frame.setId,position:[p[0]+c*x+s*z,p[1]+y,p[2]-s*x+c*z],rotation:i.rotation+yaw};
 })};
}
const productSize=p=>p?.size_m||getCloudProduct(p?.catalog_index)?.size_m||CATALOG[p?.catalog_index]?.size||[1,.8,1];
// Recover incomplete legacy layouts from a complete arrangement of this same set.
// Keep the original record untouched until the manager explicitly replaces it.
export function completeLayout(set,record){
 const state=record?.scene_state;
 if(!state?.items?.length||state.setPresetVersion>=2)return record;
 const required=setRecipe(set,null).map(x=>x.slot);
 const hasAll=items=>{const keys=new Set(slots(items).map(i=>i.slot));return required.every(k=>keys.has(k));};
 if(hasAll(state.items))return record;
 const source=(set.layouts||[]).filter(l=>l.status!=='archived'&&l.scene_state?.setPresetVersion>=2&&Array.isArray(l.scene_state.items)&&hasAll(l.scene_state.items))
  .sort((a,b)=>b.scene_state.items.length-a.scene_state.items.length||(b.scene_state.presetUpdatedAt||0)-(a.scene_state.presetUpdatedAt||0))[0];
 const items=source?.scene_state.items||setRecipe(set,record,true).map(i=>({...i,setSlot:i.slot}));
 return {...record,recovered:true,scene_state:{...state,setPresetVersion:2,referenceFrame:'set-controller',items}};
}
export function setRecipe(set,record=defaultLayout(set),raw=false){
 if(!raw&&record)record=completeLayout(set,record);
 const products=(set.products||[]).filter(p=>Number.isInteger(Number(p.catalog_index))),allowed=new Set(products.map(p=>Number(p.catalog_index)));
 const preset=slots((record?.scene_state?.items||[]).filter(x=>(record?.scene_state?.setPresetVersion>=2||allowed.has(Number(x.index)))&&Array.isArray(x.position)&&x.position.length===3&&x.position.every(Number.isFinite)&&Number.isFinite(x.rotation)));
 if(exactLayout(record?.scene_state))return preset;
 const need=[];for(const p of products){const index=Number(p.catalog_index),n=Math.max(1,Math.min(20,Math.floor(Number(p.metadata?.set_quantity??p.quantity)||1)));for(let k=0;k<n;k++)need.push({index,size:productSize(p)});}
 const result=[...preset];let right=Math.max(0,...result.map(x=>x.position[0]+(x.size?.[0]||1)/2));const counts=new Map();for(const x of need){const n=(counts.get(x.index)||0)+1;counts.set(x.index,n);if(result.filter(p=>p.index===x.index).length>=n)continue;const w=x.size[0]||1;right+=w/2+.25;result.push({...x,slot:x.index+':'+n,position:[right,x.size[1]/2,0],rotation:0});right+=w/2;}
 if(!result.length)return [];
 if(record?.scene_state?.setPresetVersion>=2)return result;
 const cx=result.reduce((n,x)=>n+x.position[0],0)/result.length,cz=result.reduce((n,x)=>n+x.position[2],0)/result.length;
 return result.map(x=>({...x,position:[x.position[0]-cx,x.position[1],x.position[2]-cz]}));
}
export function members(studio,id){return (studio?.items||[]).filter(m=>m.userData.setInstanceId===id);}
export function selectedSet(studio){const d=studio?.selected?.userData;return d?.setInstanceId&&d.setId?{id:d.setInstanceId,setId:d.setId,members:members(studio,d.setInstanceId)}:null;}
function center(items){return new THREE.Vector3(items.reduce((n,m)=>n+m.position.x,0)/items.length,0,items.reduce((n,m)=>n+m.position.z,0)/items.length);}
function marker(studio,id,setId,point,yaw=0){studio.setControllers??=new Map();let o=studio.setControllers.get(id);if(!o){o=new THREE.Object3D();o.name='CHIDO Set Controller';o.visible=false;o.userData={setInstanceId:id,setId};studio.root.add(o);studio.setControllers.set(id,o);}o.position.copy(point);o.rotation.y=yaw;return o;}
export function pruneControllers(studio){for(const [id,o] of studio.setControllers||[]){if(!members(studio,id).length){studio.root.remove(o);studio.setControllers.delete(id);}}}
export function rebuildControllers(studio,saved=[]){for(const o of studio.setControllers?.values()||[])studio.root.remove(o);studio.setControllers=new Map();
 for(const f of saved)if(f?.id&&f.setId&&Array.isArray(f.position)&&f.position.length===3&&f.position.every(Number.isFinite))marker(studio,f.id,f.setId,new THREE.Vector3(...f.position),Number(f.yaw)||0);
 for(const m of studio.items){const d=m.userData;if(d.setInstanceId&&d.setId&&!studio.setControllers.has(d.setInstanceId)){const frame=saved.find(x=>x.id===d.setInstanceId&&x.setId===d.setId);marker(studio,d.setInstanceId,d.setId,frame?.position?new THREE.Vector3(...frame.position):center(members(studio,d.setInstanceId)),Number(frame?.yaw)||0);}}}
function validTargets(studio,targets,group,preserveInternal=false){
 const solid=m=>isFloorSolid(m.userData.index)||['seating','low-tables','dining','workspace','bedroom'].includes(getCloudProduct(m.userData.index)?.metadata?.category);
 const solids=targets.filter(t=>(t.item?t.item.hidden!==true:t.mesh.visible)&&solid(t.mesh));
 const shapes=solids.map(t=>studio.collisionShape(t.mesh,t.x,t.z,t.r,undefined,true));
 const fixed=studio.collisionObstacles(null,group,true).concat(studio.items.filter(m=>!group.includes(m)&&m.visible&&!isFloorSolid(m.userData.index)&&solid(m)).map(m=>studio.collisionShape(m,undefined,undefined,undefined,undefined,true)));
 for(let i=0;i<shapes.length;i++){if(fixed.some(o=>footprintsOverlap(shapes[i],o)))return false;if(studio.roomPlan){const p=shapes[i],b=constrainFurnitureToRoom(studio.roomPlan,[p],{x:p.x,z:p.z});if(!b||Math.hypot(b.x-p.x,b.z-p.z)>.002)return false;}}
 // Legacy presets may intentionally contain overlapping table/rug or support items;
 // only reject new overlaps between solid furniture if not linked.
 if(!preserveInternal)for(let i=0;i<shapes.length;i++)for(let j=i+1;j<shapes.length;j++){const a=solids[i].mesh,b=solids[j].mesh;if(a.userData.tableId===b.userData.id||b.userData.tableId===a.userData.id)continue;if(footprintsOverlap(shapes[i],shapes[j],0))return false;}
 return true;
}
// Collision is a placement aid, never a reason to reject a requested layout.
export function settleLayoutTargets(studio,targets,ignored=[]){
 if(typeof studio.collisionShape!=='function'||typeof studio.collisionObstacles!=='function')return targets;
 const solid=t=>!t.item?.hidden&&t.mesh.visible!==false&&(isFloorSolid(t.mesh.userData.index)||['seating','low-tables','dining','workspace','bedroom'].includes(getCloudProduct(t.mesh.userData.index)?.metadata?.category));
 const fixed=studio.collisionObstacles(null,ignored,true),placed=[...fixed],solids=targets.filter(solid);
 for(const t of solids){
  const shape=studio.collisionShape(t.mesh,t.x,t.z,t.r,undefined,true);
  const inside=studio.roomPlan?constrainFurnitureToRoom(studio.roomPlan,[shape],{x:t.x,z:t.z}):null;
  const candidate=inside?{...shape,...inside}:shape;
  const fits=p=>!placed.some(o=>footprintsOverlap({...shape,...p},o));
  let spot=null;
  if(studio.roomPlan){
   const plan=studio.roomPlan;
   const candidates=[candidate];
   for(let x=-plan.w/2+.1;x<=plan.w/2;x+=.25)for(let z=-plan.d/2+.1;z<=plan.d/2;z+=.25)candidates.push({x,z});
   candidates.sort((a,b)=>Math.hypot(a.x-t.x,a.z-t.z)-Math.hypot(b.x-t.x,b.z-t.z));
   spot=candidates.find(p=>{const b=constrainFurnitureToRoom(plan,[shape],p);return b&&Math.hypot(b.x-p.x,b.z-p.z)<.002&&fits(p);});
  }
  // If the room is full, allow furniture outside instead of removing it.
  if(!spot)spot=nearestFreeFootprint(shape,placed,3);
  if(!spot){
   const edge=placed.reduce((n,p)=>Math.max(n,p.x+Math.hypot(p.hx,p.hz)),shape.x);
   spot={x:edge+Math.hypot(shape.hx,shape.hz)+.05,z:shape.z};
  }
  t.x=spot.x;t.z=spot.z;placed.push({...shape,x:t.x,z:t.z});
 }
 return targets;
}
// A set has one invisible reference per scene. Consolidate older duplicate references
// without moving or deleting any visible furniture.
export function normalizeSetControllers(studio){
 const refs=studio?.setControllers;if(!refs?.size)return;
 const preferred=studio.presetControllerId,ordered=[...refs];
 if(refs.has(preferred))ordered.sort(([a],[b])=>Number(b===preferred)-Number(a===preferred));
 const bySet=new Map();
 for(const [id,ref] of ordered){
  const setId=ref.userData.setId,keep=bySet.get(setId);
  if(!keep){bySet.set(setId,id);continue;}
  const used=new Set(members(studio,keep).map(m=>m.userData.setSlot).filter(Boolean));
  for(const m of members(studio,id)){
   const d=m.userData;d.setInstanceId=keep;
   if(!d.setSlot||used.has(d.setSlot)){let n=1;while(used.has(d.index+':'+n))n++;d.setSlot=d.index+':'+n;}
   used.add(d.setSlot);
  }
  studio.root.remove(ref);refs.delete(id);
 }
 if(!refs.has(studio.presetControllerId))studio.presetControllerId=refs.keys().next().value||null;
}
export function insertSet(studio,set,allowed){
 normalizeSetControllers(studio);
 const existing=[...(studio.setControllers||[])].find(([,ref])=>ref.userData.setId===set.id);
 if(existing)return existing[0];
 const recipe=setRecipe(set);if((!recipe.length&&!exactLayout(defaultLayout(set)?.scene_state))||recipe.some(x=>!allowed.has(x.index)))throw Error('مدل‌های این ست کامل در دسترس نیستند.');
 if(studio.items.length+recipe.length>MAX_SCENE_ITEMS)throw Error('ظرفیت این صحنه '+MAX_SCENE_ITEMS+' قطعه است.');
 const id=crypto.randomUUID(),old=studio.selected,created=[],ids=new Map(),origin=studio.virtualMode||!studio.session?new THREE.Vector3():studio.placementPoint?.clone()||new THREE.Vector3();
 try{
  for(const item of recipe){const m=studio.add(item.index,new THREE.Vector3(...item.position),{silentSelect:true,size:item.size,fabric:item.fabric,materialStyles:item.materialStyles,materialSlotStyles:item.materialSlotStyles,seats:item.seats,cushionPreset:item.cushionPreset,lampOn:item.lampOn});m.userData.setInstanceId=id;m.userData.setId=set.id;m.userData.setSlot=item.slot;m.rotation.y=item.rotation;m.position.x=item.position[0];m.position.z=item.position[2];m.position.y=item.position[1];m.userData.hidden=!!item.hidden;m.visible=!item.hidden;if(item.tint)studio.tintItem(m,item.tint);if(item.id!=null)ids.set(item.id,m);created.push({mesh:m,item});}
  for(const {mesh,item} of created){if(item.attachment&&ids.has(item.attachment.id))mesh.userData.attachment={...item.attachment,id:ids.get(item.attachment.id).userData.id};if(ids.has(item.tableId))mesh.userData.tableId=ids.get(item.tableId).userData.id;}
  const group=created.map(t=>t.mesh);const candidates=[origin];for(let ring=1;ring<=10;ring++)for(let j=0;j<12;j++){const a=j*Math.PI/6;candidates.push(origin.clone().add(new THREE.Vector3(Math.cos(a)*ring*.65,0,Math.sin(a)*ring*.65)));}
  const at=candidates.find(p=>validTargets(studio,created.map(({mesh,item})=>({mesh,x:p.x+item.position[0],z:p.z+item.position[2],r:item.rotation,item})),group,false));
  const anchor=at||origin;
  const targets=created.map(({mesh,item})=>({mesh,item,x:anchor.x+item.position[0],z:anchor.z+item.position[2],r:item.rotation}));
  if(!at)settleLayoutTargets(studio,targets,group);
  for(const t of targets){t.mesh.position.x=t.x;t.mesh.position.z=t.z;}
  marker(studio,id,set.id,anchor);studio.refreshAttachments();studio.select(group[0]||null);studio.changed();if(group.length&&studio.virtualMode&&studio.items.length===group.length)studio.fitVirtual?.();return id;
 }catch(error){for(const {mesh} of created){studio.items=studio.items.filter(m=>m!==mesh);studio.root.remove(mesh);studio.disposeObject(mesh);}const failed=studio.setControllers?.get(id);if(failed){studio.root.remove(failed);studio.setControllers.delete(id);}studio.select(old&&studio.items.includes(old)?old:null);studio.changed();throw error;}
}
export function applySetLayout(studio,instance,record,allowed=null){
 const state=record?.scene_state||{},modern=state.setPresetVersion>=2,exact=exactLayout(state);
 const group=exact?[...studio.items]:members(studio,instance.id);if(!studio.setControllers?.has(instance.id)&&!group.length)return false;
 const indexes=new Set(group.map(m=>m.userData.index));const preset=slots((state.items||[]).filter(x=>(modern||indexes.has(x.index))&&Array.isArray(x.position)&&x.position.length===3&&x.position.every(Number.isFinite)&&Number.isFinite(x.rotation)));if(!preset.length){
  if(!exactLayout(state)||state.items.length)return false;
  studio.setMotion=null;
  for(const mesh of group){studio.root.remove(mesh);studio.disposeObject(mesh);}
  studio.items=studio.items.filter(m=>!group.includes(m));
  if(group.includes(studio.selected))studio.select(null);
  for(const [id,ref] of studio.setControllers||[])if(id!==instance.id){studio.root.remove(ref);studio.setControllers.delete(id);}
  studio.refreshAttachments();studio.changed();return true;
 }
 const frame=studio.setControllers?.get(instance.id)||marker(studio,instance.id,instance.setId,center(group));
 const pivot=frame.position,yaw=frame.rotation.y,c=Math.cos(yaw),s=Math.sin(yaw);
 const cx=modern?0:preset.reduce((n,x)=>n+x.position[0],0)/preset.length,cz=modern?0:preset.reduce((n,x)=>n+x.position[2],0)/preset.length;
 const created=[],prior=studio.selected,matched=new Set(),ids=new Map();
 try{
  const target=[];
  for(const item of preset){
   let mesh=group.find(m=>!matched.has(m)&&m.userData.setSlot===item.slot&&m.userData.index===item.index&&(!exact||m.userData.setInstanceId===instance.id));
   if(!mesh&&modern)mesh=group.find(m=>!matched.has(m)&&m.userData.index===item.index&&!preset.some(p=>p.slot===m.userData.setSlot&&p.index===item.index));
   if(!mesh&&modern&&String(item.slot).startsWith('scene:'))mesh=studio.items.find(m=>!matched.has(m)&&m.userData.index===item.index&&m.userData.id===item.id);
   if(!mesh&&exact)mesh=group.find(m=>!matched.has(m)&&m.userData.index===item.index);
   if(!mesh&&modern){
    if(!allowed?.has(item.index))throw Error('یکی از مدل‌های ذخیره‌شده در کتابخانه در دسترس نیست.');
    if(studio.items.length>=MAX_SCENE_ITEMS)throw Error('ظرفیت صحنه کافی نیست.');
    mesh=studio.add(item.index,new THREE.Vector3(...item.position),{silentSelect:true,size:item.size,seats:item.seats,cushionPreset:item.cushionPreset,lampOn:item.lampOn,color:item.color,tint:item.tint,capacity:item.capacity,rugStyle:item.rugStyle,artImage:item.artImage});created.push(mesh);mesh.userData.setInstanceId=instance.id;mesh.userData.setId=instance.setId;mesh.userData.setSlot=item.slot;
   }
   if(!mesh)continue;
   matched.add(mesh);ids.set(item.id,mesh);
   const x=item.position[0]-cx,z=item.position[2]-cz;
   target.push({mesh,item,x:pivot.x+c*x+s*z,y:modern?pivot.y+item.position[1]:mesh.position.y,z:pivot.z-s*x+c*z,r:item.rotation+yaw});
  }
  if(!target.length)return false;
  // Don't silently remove furniture belonging to other arrangements.
  const extras=modern?group.filter(m=>!matched.has(m)):[];
  if(typeof studio.collisionObstacles==='function'&&!validTargets(studio,target,[...target.map(t=>t.mesh),...extras],false))settleLayoutTargets(studio,target,[...target.map(t=>t.mesh),...extras]);
  for(const mesh of extras){studio.items=studio.items.filter(m=>m!==mesh);studio.root.remove(mesh);studio.disposeObject(mesh);}
  if(extras.includes(studio.selected))studio.select(target[0].mesh);
  if(modern)for(const t of target){const {mesh,item}=t;mesh.userData.setInstanceId=instance.id;mesh.userData.setId=instance.setId;mesh.userData.setSlot=item.slot;mesh.userData.hidden=!!item.hidden;mesh.visible=!item.hidden;mesh.userData.attachment=item.attachment&&ids.has(item.attachment.id)?{...item.attachment,id:ids.get(item.attachment.id).userData.id}:null;mesh.userData.tableId=ids.get(item.tableId)?.userData.id||null;if(item.size!==undefined)mesh.userData.size=item.size;if(item.capacity!==undefined)mesh.userData.capacity=item.capacity;if(item.seats!==undefined)mesh.userData.seats=item.seats;if(item.cushionPreset!==undefined)mesh.userData.cushionPreset=item.cushionPreset;if(item.lampOn!==undefined)mesh.userData.lampOn=item.lampOn;if(item.rugStyle!==undefined)mesh.userData.rugStyle=item.rugStyle;if(item.artImage!==undefined)mesh.userData.artImage=item.artImage;if(item.color!==undefined)mesh.userData.color=item.color;if(item.tint!==undefined)mesh.userData.tint=item.tint;if(item.fabric!==undefined)mesh.userData.fabric=item.fabric;if(item.materialStyles!==undefined)mesh.userData.materialStyles=item.materialStyles?structuredClone(item.materialStyles):{};if(item.materialSlotStyles!==undefined)mesh.userData.materialSlotStyles=item.materialSlotStyles?structuredClone(item.materialSlotStyles):{};}
  if(exact)for(const [id,ref] of studio.setControllers||[])if(id!==instance.id){studio.root.remove(ref);studio.setControllers.delete(id);}
  studio.setMotion={started:performance.now(),duration:650,targets:target.map(t=>({...t,fromX:t.mesh.position.x,fromY:t.mesh.position.y,fromZ:t.mesh.position.z,fromR:t.mesh.rotation.y}))};return true;
 }catch(error){for(const mesh of created){studio.items=studio.items.filter(m=>m!==mesh);studio.root.remove(mesh);studio.disposeObject(mesh);}studio.select(prior&&studio.items.includes(prior)?prior:null);studio.changed();throw error;}
}
export function tickSetMotion(studio,time){const a=studio.setMotion;if(!a)return;const t=Math.max(0,Math.min(1,(time-a.started)/a.duration)),k=t*t*(3-2*t);for(const p of a.targets){if(!studio.items.includes(p.mesh))continue;p.mesh.position.x=p.fromX+(p.x-p.fromX)*k;p.mesh.position.z=p.fromZ+(p.z-p.fromZ)*k;if(Number.isFinite(p.y))p.mesh.position.y=p.fromY+(p.y-p.fromY)*k;const delta=Math.atan2(Math.sin(p.r-p.fromR),Math.cos(p.r-p.fromR));p.mesh.rotation.y=p.fromR+delta*k;}studio.refreshAttachments();if(t===1){studio.setMotion=null;studio.changed();}}
export function setLayoutState(studio,instance,{makeDefault=false}={}){
 const group=members(studio,instance.id);if(!studio.setControllers?.has(instance.id))throw Error('مرجع ست در صحنه نیست.');
 const state=studio.exportState(),frame=studio.setControllers.get(instance.id),p=frame.position,yaw=frame.rotation.y,c=Math.cos(yaw),s=Math.sin(yaw);
 const used=new Set(group.map(m=>m.userData.setSlot).filter(Boolean)),counts=new Map(),groupIds=new Set(group.map(m=>m.userData.id));
 const items=state.items.map(x=>{let slot=groupIds.has(x.id)?x.setSlot:null;if(!slot){let n=(counts.get(x.index)||0)+1;while(used.has('scene:'+x.index+':'+n))n++;counts.set(x.index,n);slot='scene:'+x.index+':'+n;}used.add(slot);const dx=x.position[0]-p.x,dz=x.position[2]-p.z;return {...x,setSlot:slot,setInstanceId:null,setId:null,position:[c*dx-s*dz,x.position[1]-p.y,s*dx+c*dz],rotation:angleDelta(x.rotation,yaw)};});
 return {...state,cloudProducts:(state.cloudProducts||[]).filter(p=>items.some(i=>i.index===p.catalog_index)),setControllers:[{id:instance.id,setId:frame.userData?.setId||instance.setId,position:[p.x,p.y,p.z],yaw}],roomPlan:null,architecture:{floor:[],walls:[],windows:[]},whiteFloor:false,setPresetVersion:3,referenceFrame:'set-controller',defaultSetLayout:makeDefault,presetUpdatedAt:Date.now(),items};
}
export function setColorState(studio,instance){return {version:3,items:members(studio,instance.id).map(m=>({slot:m.userData.setSlot,index:m.userData.index,tint:m.userData.tint||null,fabric:m.userData.fabric||null,materialStyles:structuredClone(m.userData.materialStyles||{}),materialSlotStyles:structuredClone(m.userData.materialSlotStyles||{})}))};}
export async function applySetColor(studio,instance,record){
 const map=record.material_map||{},group=members(studio,instance.id),legacy=slots(map.items||[]);
 let n=0;
 const ensure=async work=>{if(await work===false)throw Error('اعمال رنگ‌بندی کامل نشد. دوباره تلاش کنید.');};
 for(const m of group){
  const d=m.userData,spec=map.version===3?map.items?.find(x=>x.slot===d.setSlot&&x.index===d.index):map.version===2?legacy.find(x=>x.slot===d.setSlot&&x.index===d.index):map[String(d.index)];
  if(!spec)continue;
  if(d.loadPromise)await d.loadPromise;
  if(d.disposed||!studio.items.includes(m))continue;
  if(d.loadError)throw Error('مدل برای اعمال رنگ‌بندی بارگذاری نشده است.');
  // A saved v3 sample describes the whole material selection, including original slots.
  if(map.version===3){
   for(const index of Object.keys(d.materialSlotStyles||{}))if(!spec.materialSlotStyles?.[index])await ensure(studio.setMaterialSlotStyle(Number(index),null,m));
   for(const role of Object.keys(d.materialStyles||{}))if(!spec.materialStyles?.[role])await ensure(studio.setMaterialStyle(role,null,m));
  }
  if(spec.tint||(!map.version&&spec.color))studio.tintItem(m,spec.tint||spec.color);
  if(spec.fabric&&spec.fabric!==d.fabric)studio.setSofaFabric(spec.fabric,m);
  for(const [role,style] of Object.entries(spec.materialStyles||{}))await ensure(studio.setMaterialStyle(role,style,m));
  for(const [index,style] of Object.entries(spec.materialSlotStyles||{}))await ensure(studio.setMaterialSlotStyle(Number(index),style,m));
  n++;
 }
 studio.changed();return n;
}
import {planKind,planShape} from './plan-symbol.js?v=20261217pick1';
export function planThumbnail(record){
 const items=(record?.scene_state?.items||[]).filter(x=>!x.hidden&&Array.isArray(x.position)&&x.position.length===3&&x.position.every(Number.isFinite)&&Number.isFinite(x.rotation));
 if(!items.length)return '<svg viewBox="0 0 100 64"><text x="50" y="36" text-anchor="middle" font-size="16">ست خالی</text></svg>';
 const boxes=items.map(x=>{const w=Number(x.size?.[0])||1,d=Number(x.size?.[2])||1,c=Math.abs(Math.cos(x.rotation)),s=Math.abs(Math.sin(x.rotation));return {x,w,d,hx:(w*c+d*s)/2,hz:(w*s+d*c)/2};});
 const minX=Math.min(...boxes.map(b=>b.x.position[0]-b.hx)),maxX=Math.max(...boxes.map(b=>b.x.position[0]+b.hx)),minZ=Math.min(...boxes.map(b=>b.x.position[2]-b.hz)),maxZ=Math.max(...boxes.map(b=>b.x.position[2]+b.hz)),cx=(minX+maxX)/2,cz=(minZ+maxZ)/2,scale=Math.min(90/Math.max(.1,maxX-minX),54/Math.max(.1,maxZ-minZ));
 const drawings=boxes.map(({x,w,d})=>{
  const index=Number(x.index??x.catalog_index),product=getCloudProduct(index)||CATALOG[index];
  const kind=planKind(index,product?.name,product?.metadata?.category);
  const shape=planShape({kind,index,w:w*scale,d:d*scale,seats:x.seats,round:/گرد|round/i.test(product?.name||'')});
  const pose='translate('+(50+(x.position[0]-cx)*scale)+' '+(32+(x.position[2]-cz)*scale)+') rotate('+(-x.rotation*180/Math.PI)+')';
  return {rug:kind==='rug',svg:'<g transform="'+pose+'">'+shape+'</g>'};
 });
 return '<svg viewBox="0 0 100 64" aria-hidden="true"><rect x="1" y="1" width="98" height="62" rx="4" fill="#efeee8"/>'+
  drawings.sort((a,b)=>Number(b.rug)-Number(a.rug)).map(p=>p.svg).join('')+'</svg>';
}
