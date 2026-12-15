import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicModels,publicSwatches,demoRecipe,numberedSlots} from '../website/demo-domain.mjs';
const doc=JSON.parse(readFileSync(new URL('../assets/library/index.json',import.meta.url),'utf8'));
test('demo only uses published public repository models',()=>{
 const models=publicModels({...doc,items:[...doc.items,{kind:'model',company:'private',catalog_index:22,status:'published',files:{glb:'assets/chido/private.glb'}}]});
 assert.ok(models.some(x=>x.catalog_index===32));
 assert.ok(models.every(x=>!x.company));
 const indexes=new Set(models.map(x=>x.catalog_index));
 const a=demoRecipe('conversation',indexes),b=demoRecipe('l',indexes);
 assert.ok(a.length>1);assert.notDeepEqual(a,b);assert.ok(a.every(x=>indexes.has(x.index)));
});
test('independent fabric and wood slots are numbered without hiding any',()=>{
 const slots=[{id:0,role:'fabric'},{id:1,role:'fabric'},{id:2,role:'wood'},{id:3,role:'wood'}];
 assert.deepEqual(numberedSlots(slots,{fabric:'پارچه',wood:'چوب'}).map(x=>x.label),['پارچه 1','پارچه 2','چوب 1','چوب 2']);
});
test('demo replaces the dashboard section and loads its iframe only on request',()=>{
 const home=readFileSync(new URL('../website/index.html',import.meta.url),'utf8');
 assert.match(home,/id="interactive-demo"/);assert.doesNotMatch(home,/فضای اختصاصی مجموعه<\/span>/);
 assert.match(home,/createElement\('iframe'\)/);assert.doesNotMatch(home,/<iframe[^>]*src=/);
});

test('only the original public bundled sample swatches are available',()=>{
 assert.deepEqual(publicSwatches(doc,'fabric').map(x=>x.name),['dark','creme','gray']);
 assert.deepEqual(publicSwatches(doc,'wood').map(x=>x.name),['oak','walnut','black']);
});
