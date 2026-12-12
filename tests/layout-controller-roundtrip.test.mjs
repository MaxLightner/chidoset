import test from 'node:test';import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import {setLayoutState,setRecipe,planThumbnail,applySetLayout,tickSetMotion} from '../set-instances.js';
const fixture=()=>{
 const root=new THREE.Group(),frame=new THREE.Object3D();frame.position.set(5,0,8);frame.rotation.y=Math.PI/2;
 const a=new THREE.Object3D();a.position.set(5,.5,6);a.rotation.y=Math.PI/2;a.userData={id:1,index:101,setSlot:'101:1',setInstanceId:'g',setId:'set'};
 const b=new THREE.Object3D();b.position.set(6,.3,8);b.userData={id:2,index:202};
 const studio={root,items:[a,b],setControllers:new Map([['g',frame]]),exportState:()=>({items:[{...a.userData,position:a.position.toArray(),rotation:a.rotation.y,size:[2,1,1]},{...b.userData,position:b.position.toArray(),rotation:b.rotation.y,size:[.5,.6,.5]}],cloudProducts:[]}),collisionObstacles:()=>[],refreshAttachments(){},changed(){},select(m){this.selected=m;}};
 return {studio,instance:{id:'g',setId:'set',members:[a]},a,b};
};
test('official layout uses controller coordinates, not a moving centroid; captures loose accessories',()=>{
 const {studio,instance}=fixture(),state=setLayoutState(studio,instance);
 assert.equal(state.setPresetVersion,3);assert.equal(state.items.length,2);
 assert.ok(Math.abs(state.items[0].position[0]-2)<1e-8);
 assert.ok(Math.abs(state.items[1].position[2]-1)<1e-8);
 assert.equal(state.items[1].setSlot,'scene:202:1');
 assert.equal(state.items[1].rotation,-Math.PI/2);
 assert.equal((planThumbnail({scene_state:state}).match(/<rect/g)||[]).length,3);
 const set={products:[{catalog_index:101,size_m:[2,1,1]}]};
 assert.equal(setRecipe(set,{scene_state:state}).length,2);
 assert.deepEqual(state.setControllers,[{id:'g',setId:'set',position:[5,0,8],yaw:Math.PI/2}]);
});
test('saved controller-relative layout round trips position and angle for all objects',()=>{
 const {studio,instance,a,b}=fixture(),state=setLayoutState(studio,instance);
 a.position.set(0,.5,0);b.position.set(0,.3,0);a.rotation.y=0;
 assert.equal(applySetLayout(studio,instance,{scene_state:state},new Set([101,202])),true);
 tickSetMotion(studio,studio.setMotion.started+650);
 assert.ok(a.position.distanceTo(new THREE.Vector3(5,.5,6))<1e-8);
 assert.ok(b.position.distanceTo(new THREE.Vector3(6,.3,8))<1e-8);
 assert.equal(a.rotation.y,Math.PI/2);assert.equal(b.userData.setInstanceId,'g');
});
