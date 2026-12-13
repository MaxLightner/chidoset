import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {settleLayoutTargets} from '../set-instances.js';
import {footprint,footprintsOverlap} from '../collision.js';
import {STATIC_FILES} from '../offline-files.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('view24 places overlapping furniture instead of refusing the layout',()=>{
 const mesh=()=>({visible:true,userData:{index:24}});
 const targets=[{mesh:mesh(),x:0,z:0,r:0},{mesh:mesh(),x:0,z:0,r:0}];
 const fixed=footprint([1,1,1],0,0);
 const studio={collisionShape:(m,x,z,r)=>footprint([1,1,1],x,z,r),collisionObstacles:()=>[fixed]};
 settleLayoutTargets(studio,targets);
 const shapes=targets.map(t=>studio.collisionShape(t.mesh,t.x,t.z,t.r));
 assert.equal(shapes.length,2);
 assert.ok(shapes.every(s=>!footprintsOverlap(s,fixed)));
 assert.ok(!footprintsOverlap(...shapes));
});
test('view24 installation never includes furniture GLBs or full library texture prefetch',()=>{
 assert.ok(STATIC_FILES.every(p=>!p.endsWith('.glb')));
 const code=read('offline-ui.js');
 const part=code.slice(code.indexOf('export function prepareOffline('),code.indexOf('export function mountOfflineTools'));
 assert.doesNotMatch(part,/fetch\(url|queue\.shift|cache\.put/);
 assert.match(part,/persistAuthorizedCatalog\(current,\{sets,demo,unified\},startedAt\)/);
 assert.match(code,/const keys=catalogAssetKeys\(catalog\)/);
});
test('view24 mouse wheel is consumed by preset sheet and camera reset is in top controls',()=>{
 assert.match(read('app.js'),/arToolSheet'\)\.addEventListener\('wheel'/);
 assert.match(read('app.js'),/sheet\.scrollTop\+=delta/);
 assert.match(read('index.html'),/نمای طبیعی<\/label><button id="resetVirtualView"/);
 assert.match(read('studio.js'),/this\.camera\.up\.set\(0,1,0\)/);
});
