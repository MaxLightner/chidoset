import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import {Studio} from '../studio.js';
import {modelCacheKey} from '../model-asset-cache.js';

function monitorFixture(){
 const studio=Object.create(Studio.prototype),adds=[],removes=[],styles=[];
 Object.assign(studio,{
  items:[],serial:0,root:new THREE.Group(),floorFrame:new THREE.Group(),
  model:{correction:1,restore(){}},measureTool:{setCorrection(){}},
  architecture:{data:{floor:[]},restore(){}},whiteFloor:{visible:false},
  syncSpatial(){},setGuides(){},select(){},changed(){},
  add(index,position,options){
   const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial());
   mesh.userData={id:++this.serial,index,product:{size:options.size||[1,1,1]},fabric:options.fabric||'dark',materialStyles:options.materialStyles||{},materialSlotStyles:options.materialSlotStyles||{}};
   mesh.position.copy(position);this.root.add(mesh);this.items.push(mesh);adds.push(mesh);return mesh;
  },
  disposeObject(mesh){removes.push(mesh);mesh.userData.disposed=true;},
  setMaterialStyle(role,style,mesh){styles.push({role,style,id:mesh.userData.id});mesh.userData.materialStyles[role]=style||undefined;return Promise.resolve(true);},
  setMaterialSlotStyle(index,style,mesh){styles.push({index,style,id:mesh.userData.id});if(style)mesh.userData.materialSlotStyles[index]=style;else delete mesh.userData.materialSlotStyles[index];return Promise.resolve(true);}
 });
 return {studio,adds,removes,styles};
}
function item(id,x=0,styles={}){return {id,index:4,size:[1,1,1],position:[x,.5,0],rotation:0,color:'#ffffff',materialStyles:styles};}
function state(items){return {items,cloudProducts:[],spatial:{},architecture:{floor:[],walls:[],windows:[]},floorPose:new THREE.Matrix4().toArray()};}

test('live monitor inserts and moves an object without destroying its mesh',()=>{
 const {studio,adds,removes}=monitorFixture();
 assert.equal(studio.syncLiveState(state([item(7)])),true);
 const original=studio.items[0];
 studio.syncLiveState(state([item(7,2)]));
 assert.equal(studio.items[0],original);
 assert.equal(original.position.x,2);
 assert.equal(adds.length,1);
 assert.equal(removes.length,0);
 assert.equal(studio.root.visible,true);
});

test('live monitor keeps one model while updating its fabric and removes only deleted items',()=>{
 const {studio,adds,removes,styles}=monitorFixture();
 studio.syncLiveState(state([item(7),item(8,3)]));
 const kept=studio.items[0],removed=studio.items[1];
 studio.syncLiveState(state([item(7,1,{wood:{source:'wood:oak'}})]));
 assert.equal(studio.items.length,1);
 assert.equal(studio.items[0],kept);
 assert.equal(removes.length,1);
 assert.equal(removes[0],removed);
 assert.equal(adds.length,2);
 assert.deepEqual(styles.map(s=>s.style?.source),['wood:oak']);
});

test('persistent GLB cache uses a stable asset key without retaining signed tokens',()=>{
 const first='https://zeeztpblibcqtxompvxa.supabase.co/storage/v1/object/sign/chido-assets/models/sofa.glb?token=first';
 const renewed=first.replace('first','new-token');
 assert.equal(modelCacheKey(first),modelCacheKey(renewed));
 assert.notEqual(modelCacheKey(first),modelCacheKey(first.replace('sofa.glb','chair.glb')));
 assert.ok(!modelCacheKey(first).includes('token'));
});

test('live slot changes and reset update existing model without replacement',()=>{
 const {studio,adds,styles}=monitorFixture();studio.syncLiveState(state([{...item(7),materialSlotStyles:{2:{source:'wood:oak'}}}]));
 assert.equal(studio.items[0].userData.materialSlotStyles[2].source,'wood:oak');const mesh=studio.items[0];
 studio.syncLiveState(state([{...item(7),materialSlotStyles:{2:{source:'wood:walnut'}}}]));
 studio.syncLiveState(state([{...item(7),materialSlotStyles:{}}]));
 assert.equal(studio.items[0],mesh);assert.equal(adds.length,1);assert.deepEqual(styles.map(s=>s.style?.source||null),['wood:walnut',null]);
});

test('a position or architecture update keeps the same mesh, even after a failed model load or sub-micron size roundoff',()=>{
 const {studio,adds,removes}=monitorFixture();
 studio.syncLiveState(state([item(7)]));
 const mesh=studio.items[0];mesh.userData.loadError=true;
 studio.syncLiveState({...state([{...item(7,3),rotation:.5,size:[1.00000001,1,1]}]),whiteFloor:true});
 assert.equal(studio.items[0],mesh);assert.equal(mesh.position.x,3);assert.equal(mesh.rotation.y,.5);
 assert.equal(adds.length,1);assert.equal(removes.length,0);
 studio.syncLiveState(state([{...item(7,3),size:[2,1,1]}]));
 assert.equal(adds.length,2);assert.equal(removes.length,1);
});

test('camera-side exterior walls and ceiling hide and restore using the shared room polygon',()=>{
 const {studio}=monitorFixture(),group=new THREE.Group();
 studio.root.add(group);studio.camera=new THREE.PerspectiveCamera();
 const floor=[{x:-2,z:-2},{x:2,z:-2},{x:2,z:2},{x:-2,z:2}];
 const walls=floor.map((a,i)=>{const b=floor[(i+1)%floor.length];return {id:'wall'+i,x1:a.x,z1:a.z,x2:b.x,z2:b.z,height:3,thickness:.24};});
 const containers=walls.map(w=>{const g=new THREE.Group();g.userData.wallId=w.id;group.add(g);return g;});
 const roof=new THREE.Group();roof.userData.roomCeiling=true;group.add(roof);
 studio.architecture={group,data:{floor,walls}};
 studio.camera.position.set(0,1,-4);studio.updateRoomCutaway(false,studio.camera);
 assert.equal(containers[0].visible,false);assert.equal(containers[2].visible,true);assert.equal(roof.visible,false);
 studio.lastCutawayAt=-Infinity;studio.camera.position.set(0,1,0);studio.updateRoomCutaway(false,studio.camera);
 assert.ok(containers.every(w=>w.visible));assert.equal(roof.visible,true);
});

test('moving or rotating furniture in the editor emits a pose update instead of rebuilding panels',()=>{
 const {studio}=monitorFixture();studio.roomPlan={};studio.model.locked=true;
 const mesh=studio.add(4,new THREE.Vector3(0,.5,0),{size:[1,1,1]});studio.selected=mesh;
 studio.safeObjectMotion=(_m,p)=>p;studio.safeObjectRotation=(_m,r)=>r;
 studio.keepOnFloor=()=>{};studio.refreshAttachments=()=>{};studio.updateArtFloorHandle=()=>{};studio.snapToSupport=()=>{};
 let panels=0,motions=0;studio.changed=()=>panels++;studio.onLiveChange=reason=>{assert.equal(reason,'drag');motions++;};
 studio.moveRoomFurniture(mesh.userData.id,1,2,{moving:true});studio.rotate(45,{moving:true});
 assert.equal(mesh.position.x,1);assert.equal(mesh.rotation.y,Math.PI/4);assert.equal(panels,0);assert.equal(motions,2);
 studio.rotate(90);assert.equal(panels,1);
});
