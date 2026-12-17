import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.js';
import {createFurniture,furnitureHit} from '../furniture.js';
import {outlineFor,dragGain,dragTarget,startDrag} from '../selection.js';
import {projectPlan,planHit,visualPlanBounds,planFootprint} from '../plan-symbol.js';
import {Studio} from '../studio.js';
import {LiveMiniMap} from '../minimap.js';
function raster(item,size){
 const gen=projectPlan(item,size);
 for(;;){const step=gen.next();if(step.done)return step.value;}
}
function box(x,y,z,w,h,d){
 const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshBasicMaterial());
 m.position.set(x,y,z);return m;
}
test('invisible proxy, baked shadow, hidden meshes and outline never block the model behind',()=>{
 const proxy=box(0,0,0,3,3,3);proxy.layers.set(1);proxy.userData.imported=true;proxy.userData.modelLoaded=true;
 const leg=box(.6,0,0,.2,1,.2),shadow=box(0,0,0,3,2,3),hidden=box(0,0,0,2,2,2);
 shadow.userData.chidoBakedShadow=true;hidden.visible=false;proxy.add(leg,shadow,hidden);
 const rear=box(0,0,-3,2,2,1);rear.updateMatrixWorld(true);
 const contour=outlineFor(proxy);proxy.updateMatrixWorld(true);
 assert.equal(contour.children.length,1);
 const ray=new T.Raycaster(new T.Vector3(0,0,4),new T.Vector3(0,0,-1));ray.layers.enable(1);
 assert.equal(furnitureHit(ray,[proxy,rear]).object,rear);
 ray.ray.origin.x=.6;assert.equal(furnitureHit(ray,[proxy,rear]).object,proxy);
 proxy.visible=false;assert.equal(furnitureHit(ray,[proxy]),null);
 contour.release();assert.equal(contour.parent,null);
});
test('plan uses local +Z down and preserves an asymmetric gap through yaw and parent transforms',()=>{
 const root=new T.Group(),item=new T.Group();
 root.add(item);root.rotation.y=.72;root.scale.setScalar(1.3);
 item.rotation.y=Math.PI/2;item.position.x=3;
 item.add(box(-.5,0,-.5,.8,1,.8));
 const symbol=raster(item,[2,1,2]);assert.equal(symbol.nx,128);
 for(const angle of [0,Math.PI/2,-Math.PI/2,Math.PI,.82]){
  const v={x:1,z:2,w:2,d:2,angle,symbol},c=Math.cos(angle),s=Math.sin(angle);
  const world=(x,z)=>({x:1+x*c+z*s,z:2-x*s+z*c});
  assert.ok(planHit(v,world(-.5,-.5)));
  assert.ok(!planHit(v,world(.5,.5)));
 }
});
test('sofa back and seat have different elevations and the table is lighter detail',()=>{
 const size=[2.1,.85,.9],p=raster(createFurniture(0,size,'red'),size);
 const band=z=>p.bands[Math.floor(p.nz*z)*p.nx+64];
 assert.ok(band(.09)>band(.72));
 const table=raster(createFurniture(2,[1.1,.4,.6],'gray'),[1.1,.4,.6]);
 assert.equal(table.bands[Math.floor(table.nz*.5)*table.nx+64],1);
});
test('AR drag slows gently with distance, suppresses jitter, caps jumps and never catches up',()=>{
 assert.deepEqual([1,2,3,4,5,6,9].map(d=>dragGain(d)),[1,.93,.85,.78,.71,.65,.65]);
 assert.ok(dragGain(3.5)<.85&&dragGain(3.5)>.78);
 const item=new T.Group(),camera=new T.PerspectiveCamera();
 const studio={selected:item,activeCamera:()=>camera,rootLocal:p=>p};
 const target={getBoundingClientRect:()=>({height:800})};
 const e=x=>({clientX:x,clientY:20});
 const g=startDrag(e(0));camera.position.z=1;
 assert.equal(dragTarget(studio,e(4),target,g),null);
 const near=dragTarget(studio,e(10),target,g);
 camera.position.z=6;
 const far=dragTarget(studio,e(20),target,g);
 assert.ok(Math.abs(near.x*.65-far.x)<1e-6);
 assert.ok(dragTarget(studio,e(500),target,g).length()<=.180001);
 assert.equal(dragTarget(studio,e(500),target,g),null);
});
test('virtual 3D drag is distance independent and has no AR event cap',()=>{
 assert.deepEqual([1,2,3,4,5,6,9,100].map(d=>dragGain(d,true)),Array(8).fill(1));
 const item=new T.Group(),camera=new T.PerspectiveCamera();
 const target={getBoundingClientRect:()=>({height:800})};
 const studio={selected:item,activeCamera:()=>camera,rootLocal:p=>p,virtualMode:true,renderer:{domElement:target}};
 const e=x=>({clientX:x,clientY:20});
 camera.position.z=1;const near=dragTarget(studio,e(50),target,startDrag(e(0)));
 camera.position.z=15;const far=dragTarget(studio,e(50),target,startDrag(e(0)));
 assert.ok(Math.abs(near.x-.25)<1e-6);assert.equal(far.x,near.x);
});
test('locked drag works from unrelated points, re-grabs, twists and unlocks on deletion',()=>{
 const studio=Object.create(Studio.prototype),camera=new T.PerspectiveCamera(),root=new T.Group();
 camera.position.z=3;
 const m=box(0,.4,0,1,.8,.7);m.userData={id:1,index:1,height:.8};root.add(m);
 let settles=0;
 Object.assign(studio,{items:[m],root,points:new Map(),session:{},tracking:true,model:{locked:true},measureTool:{active:false},
 activeCamera:()=>camera,updateArtFloorHandle(){},changed(){},settleObjectsAfterDrag(){settles++}});
 studio.lockItem(m);
 const target={setPointerCapture(){},getBoundingClientRect:()=>({height:800})};
 const e=(x,id=1,y=30)=>({clientX:x,clientY:y,preventDefault(){},pointerId:id});
 studio.down(e(800),target);studio.drag(e(802),target);studio.up(e(802),target);
 assert.equal(settles,0);assert.equal(m.position.x,0);
 for(const x of [10,700]){
  studio.down(e(x),target);studio.drag(e(x+12),target);studio.up(e(x+12),target);
  assert.equal(studio.lockedItem,m);
 }
 assert.ok(m.position.x>.10&&m.position.x<.104);
 studio.down(e(10),target);studio.down(e(100,2),target);studio.drag(e(100,2,120),target);
 assert.ok(Math.abs(m.rotation.y)>.7);
 studio.up(e(100,2,120),target);studio.up(e(10),target);
 studio.remove();assert.equal(studio.lockedItem,null);assert.equal(studio.selected,null);
});
test('second tap cycles through overlapped objects and hidden items are not drawn',()=>{
 const a=box(0,.01,0,3,.02,3),b=box(0,.4,0,1,.8,1),hidden=box(0,2,0,1,1,1);
 hidden.visible=false;
 for(const [i,m] of [a,b,hidden].entries())m.userData={id:i+1,index:i===0?7:1,product:{size:[1,1,1],name:'test'}};
 const items=[b,hidden,a],studio={items,model:{a:{x:0,z:0},b:{x:1,z:0},layoutYaw:0,correction:1},
  select(m){this.selected=m;},planPosition:m=>m.position};
 const m=Object.assign(Object.create(LiveMiniMap.prototype),{expanded:true,tool:'select',zoom:1,panX:0,panZ:0,
  drawingPoints:[],pointers:new Map(),getStudio:()=>studio,point:()=>({x:0,z:0}),angleInput:{},
  panel:{querySelector:()=>({})},svg:{setAttribute(){},setPointerCapture(){},releasePointerCapture(){}}});
 m.render();assert.deepEqual(m.planItems.map(v=>v.mesh),[a,b]);
 const e={pointerId:1,clientX:20,clientY:20,preventDefault(){},stopPropagation(){}};
 m.start(e);m.end(e);assert.equal(studio.selected,b);m.start(e);assert.equal(studio.selected,a);
});

test('a wide sofa with stale square catalog dimensions retains its entire footprint and yaw',()=>{
 const item=new T.Group();item.userData.product={size:[.9,.9,.9]};
 item.add(box(.2,.4,0,2.4,.8,.9));item.rotation.y=Math.PI/2;
 const bounds=visualPlanBounds(item);
 assert.ok(Math.abs(bounds.w-2.4)<1e-5);
 assert.ok(Math.abs(bounds.cx-.2)<1e-5);
 const gen=projectPlan(item,item.userData.product.size,undefined,bounds);let step;do{step=gen.next();}while(!step.done);
 const symbol={...step.value,bounds},pos={x:3,z:4};
 const v={...planFootprint(item,symbol,1,Math.PI/2,pos),angle:Math.PI/2,symbol};
 assert.ok(Math.abs(v.w-2.4)<1e-5);assert.ok(Math.abs(v.z-3.8)<1e-5);
 assert.ok(planHit(v,{x:3,z:4.7}));assert.ok(planHit(v,{x:3,z:2.8}));
 assert.ok(!planHit(v,{x:4,z:3.8}));
});

