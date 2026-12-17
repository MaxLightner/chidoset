import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
test('authorized standalone models appear without fake set actions',()=>{
 assert.match(app,/محصولات مستقل/);
 const start=app.indexOf('function publishedCatalogIndexes()'),end=app.indexOf('function getActiveCloudSet()',start);
 const fn=new Function('cloudMembership','showroomIndexes','cloudSets','isSetMember',app.slice(start,end)+'return [...publishedCatalogIndexes()];');
 assert.deepEqual(fn({},new Set([2002,2003,31]),[{products:[{catalog_index:2002,status:'live',active:true}]}],p=>p.active!==false&&p.status==='live'),[2002,2003,31]);
});
