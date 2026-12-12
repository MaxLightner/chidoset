import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
test('sets27 does not invent standalone furniture rows or allow unassigned furniture',()=>{
 assert.doesNotMatch(app,/محصولات مستقل/);
 const start=app.indexOf('function publishedCatalogIndexes()'),end=app.indexOf('function getActiveCloudSet()',start);
 const fn=new Function('cloudMembership','showroomIndexes','cloudSets','accessoryCategory',app.slice(start,end)+'return [...publishedCatalogIndexes()];');
 assert.deepEqual(fn({},new Set([2002,2003,31]),[{products:[{catalog_index:2002,status:'live',active:true}]}],i=>i===31?'rug':null),[31,2002]);
});
