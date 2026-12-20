import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultRoomPlan,replaceRoomWall,moveRoomWall,roomWalls,wallAnchor,resizeRoomOpening,sizedRoomPlan,elementSpec} from '../room-plan.js';

test('L-shaped wall moves orthogonally and retains existing openings',()=>{
 const initial=defaultRoomPlan();
 initial.elements=[{id:'window',type:'win_std_2',wall:'south',u:3,width:1.4}];
 const plan=replaceRoomWall(initial,'north',[{x:-3.4,z:-2.9},{x:-3.4,z:-1.5},{x:-1,z:-1.5},{x:-1,z:-2.9}]);
 assert.ok(plan);
 const host=roomWalls(plan).find(w=>Math.abs(w.z1+1.5)<.01&&Math.abs(w.z2+1.5)<.01);
 assert.ok(host);
 const moved=moveRoomWall(plan,host.id,.4);
 assert.ok(moved);
 assert.equal(roomWalls(moved).find(w=>w.id===host.id).z1,-1.1);
 assert.deepEqual(wallAnchor(moved,'south',moved.elements[0].u),wallAnchor(plan,'south',plan.elements[0].u));
 assert.equal(moveRoomWall(moved,host.id,10),null);
});
test('opening end handle preserves opposite end; accepts small room dimensions',()=>{
 const plan=defaultRoomPlan();plan.elements=[{id:'window',type:'win_std_2',wall:'south',u:3,width:1.4}];
 const resized=resizeRoomOpening(plan,'window',1,4.1);
 assert.ok(resized);
 assert.equal(elementSpec(resized.elements[0]).width,1.8);
 assert.ok(Math.abs(resized.elements[0].u-1.8/2-2.3)<1e-8);
 assert.equal(resizeRoomOpening(plan,'window',1,9),null);
 assert.ok(sizedRoomPlan(defaultRoomPlan(),2,2.4));
});
