import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { createFurniture } from '../furniture.js';
import {changeRole,roleMaterials,poseOf,movementFrom} from '../demo-logic.js';
function item(index,id){const x=createFurniture(index,[2,.85,.9],'#ddddee');x.userData.index=index;x.userData.id=id;return x;}
test('fabric and wood target separate materials on selected sofa',()=>{const a=item(0,1),b=item(1,2);const bcolor=b.material.color.getHexString(),wood=a.getObjectByName('wooden-legs').material;const w=wood.color.getHexString();assert.equal(changeRole(a,'fabric','#9fb19e'),true);assert.equal(a.material.color.getHexString(),'9fb19e');assert.equal(wood.color.getHexString(),w);assert.equal(b.material.color.getHexString(),bcolor);assert.equal(changeRole(a,'fabric','#9fb19e'),false);assert.equal(changeRole(a,'wood','#5f3a23'),true);assert.equal(wood.color.getHexString(),'5f3a23');assert.equal(a.material.color.getHexString(),'9fb19e');});
test('table rejects fabric and wood applies to tabletop and legs',()=>{const a=item(2,3);assert.equal(roleMaterials(a,'fabric').length,0);assert.equal(changeRole(a,'fabric','#abcdef'),false);assert.equal(changeRole(a,'wood','#ae824d'),true);assert.ok(roleMaterials(a,'wood').every(x=>x.color.getHexString()==='ae824d'));});
test('gesture completion detects actual transform of same object only',()=>{const a=item(0,4),b=item(1,5),before=poseOf(a);assert.deepEqual(movementFrom(before,poseOf(b)),{distance:0,angle:0});a.position.x=.1;a.rotation.y=Math.PI/4;const moved=movementFrom(before,poseOf(a));assert.ok(moved.distance>.06);assert.ok(moved.angle>.1);});
