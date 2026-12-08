import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,Matrix4} from '../vendor/three.module.js';
import {FloorScanner} from '../surfaces.js';
import {Studio} from '../studio.js';

function floorHit(x,y,z){
 const matrix=new Matrix4().makeTranslation(x,y,z).toArray();
 return {getPose:()=>({transform:{matrix}})};
}

test('a missing central hit keeps the floor preview without permitting stale confirmation',()=>{
 const scanner=new FloorScanner(),viewer=new Vector3(0,1.5,0);
 const center=[floorHit(0,0,-1)],sides=[floorHit(-.3,0,-1),floorHit(.3,0,-1)];
 const initial=scanner.update(center,sides,null,viewer,100);
 assert.equal(scanner.ready,true);
 assert.deepEqual(scanner.update([],sides,null,viewer,140).toArray(),initial.toArray());
 assert.equal(scanner.ready,false);
 assert.equal(scanner.history.length,3);
 assert.deepEqual(scanner.update(center,[],null,viewer,180).toArray(),initial.toArray());
 assert.equal(scanner.ready,true);
 assert.equal(scanner.update([],[],null,viewer,600),null);
 scanner.update([],[],null,viewer,3000);
 assert.equal(scanner.history.length,0);
});

test('an orientation transition preserves the floor, scale, scan and furniture',()=>{
 const floor=new Vector3(1,0,-2),furniture=new Vector3(.5,.4,-1);
 const studio=Object.create(Studio.prototype);
 Object.assign(studio,{session:{},model:{origin:floor,locked:true,correction:1.05},
  selected:{position:furniture},scanner:{point:floor.clone(),ready:true},
  anchorLastTime:100,points:new Map([[1,{clientX:12,clientY:40}]]),gesture:{kind:'object'}});
 studio.onARViewportChange();
 assert.equal(studio.viewIsSettling(),true);
 assert.equal(studio.points.size,0);
 assert.equal(studio.gesture,null);
 assert.equal(studio.anchorLastTime,0);
 assert.deepEqual(studio.model.origin.toArray(),[1,0,-2]);
 assert.equal(studio.model.locked,true);
 assert.equal(studio.model.correction,1.05);
 assert.equal(studio.scanner.ready,true);
 assert.deepEqual(studio.scanner.point.toArray(),[1,0,-2]);
 assert.deepEqual(studio.selected.position.toArray(),[.5,.4,-1]);
});
