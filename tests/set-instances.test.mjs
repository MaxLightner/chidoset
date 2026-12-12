import test from 'node:test';import assert from 'node:assert/strict';import {slots,setRecipe,defaultLayout,selectedSet,applySetLayout,tickSetMotion} from '../set-instances.js';
const set={id:'s',products:[{catalog_index:22,size_m:[2,.8,1]},{catalog_index:24,size_m:[1,.8,1],metadata:{set_quantity:2}}],layouts:[]};
test('a set expands repeat quantities into stable independent slots',()=>{const items=setRecipe(set);assert.equal(items.length,3);assert.deepEqual(items.map(x=>x.slot),['22:1','24:1','24:2']);assert.equal(new Set(items.map(x=>x.position[0])).size,3);});
test('published default is preferred and missing pieces remain in the complete recipe',()=>{const record={id:'l',scene_state:{defaultSetLayout:true,items:[{index:22,id:4,position:[5,.4,3],rotation:1,size:[2,.8,1]}]}};const s={...set,layouts:[record]};assert.equal(defaultLayout(s).id,'l');assert.equal(setRecipe(s).length,3);assert.equal(setRecipe(s)[0].rotation,1);});
test('set selection isolates identical catalog products belonging to separate instances',()=>{const a={userData:{setInstanceId:'one',setId:'s'}},b={userData:{setInstanceId:'two',setId:'s'}};assert.deepEqual(selectedSet({selected:a,items:[a,b]}).members,[a]);assert.equal(selectedSet({selected:{userData:{}},items:[a,b]}),null);});
test('applying a preset animates only members of the selected set',()=>{const make=(id,slot,x)=>({userData:{setInstanceId:id,setId:'s',setSlot:slot,index:24,product:{size:[1,1,1]}},position:{x,z:0},rotation:{y:0},visible:true});const a=make('one','24:1',0),b=make('one','24:2',4),other=make('two','24:1',20);const s={root:{add(){}},items:[a,b,other],selected:a,collisionShape:(m,x=m.position.x,z=m.position.z,r=0)=>({x,z,angle:r,hx:.5,hz:.5}),collisionObstacles:()=>[],refreshAttachments(){},changed(){}};assert.equal(applySetLayout(s,selectedSet(s),{scene_state:{items:[{index:24,setSlot:'24:1',position:[-1,.5,0],rotation:0},{index:24,setSlot:'24:2',position:[1,.5,0],rotation:0}]}}),true);tickSetMotion(s,s.setMotion.started+700);assert.equal(a.position.x,1);assert.equal(b.position.x,3);assert.equal(other.position.x,20);});

test('incomplete legacy default restores the complete set including repeated chairs without mutating stored positions',async()=>{
 const {completeLayout}=await import('../set-instances.js');
 const legacy={scene_state:{defaultSetLayout:true,items:[{index:22,position:[0,0,0],rotation:0}]}};
 const full={scene_state:{setPresetVersion:2,items:setRecipe(set,null).map(i=>({...i,setSlot:i.slot}))}};
 const catalog={...set,layouts:[legacy,full]};
 assert.equal(completeLayout(catalog,legacy).scene_state.items.length,3);
 assert.equal(setRecipe(catalog).length,3);
 assert.equal(legacy.scene_state.items.length,1);
 assert.equal(completeLayout(catalog,full),full);
});

test('controller saves independently of membership and restores a rotated partial layout without padding',async()=>{
 const {setLayoutState,restoreControllerPose,rebuildControllers,controllerInstance,insertSet}=await import('../set-instances.js');
 const frame={position:{x:4,y:0,z:-2},rotation:{y:Math.PI/2},userData:{setId:'s'}};
 const item={id:1,index:24,setInstanceId:'a',setId:'s',setSlot:'24:2',position:[5,.4,3],rotation:.25};
 const studio={items:[{userData:item}],setControllers:new Map([['a',frame]]),exportState:()=>({items:studio.items.map(m=>m.userData)})};
 const save=()=>JSON.parse(JSON.stringify(setLayoutState(studio,controllerInstance(studio,'a'),{makeDefault:true})));
 const partial=save();
 assert.deepEqual(partial.setControllers,[{id:'a',setId:'s',position:[4,0,-2],yaw:Math.PI/2}]);
 assert.deepEqual(setRecipe({...set,layouts:[{scene_state:partial}]}).map(m=>m.slot),['24:2']);
 const restored=restoreControllerPose(partial).items[0];
 assert.equal(restored.setInstanceId,'a');
 restored.position.forEach((v,i)=>assert.ok(Math.abs(v-item.position[i])<1e-8));
 assert.ok(Math.abs(restored.rotation-item.rotation)<1e-8);
 studio.items=[];
 const empty=save(),catalog={...set,layouts:[{scene_state:empty}]};
 assert.deepEqual(setRecipe(catalog),[]);
 const target={items:[],root:{add(){},remove(){}},collisionObstacles:()=>[],select(){},changed(){},refreshAttachments(){}};
 rebuildControllers(target,empty.setControllers);
 assert.equal(controllerInstance(target,'a').setId,'s');
 const id=insertSet(target,catalog,new Set());
 assert.equal(controllerInstance(target,id).members.length,0);
 assert.throws(()=>setLayoutState(target,{id:'missing'}));
});
