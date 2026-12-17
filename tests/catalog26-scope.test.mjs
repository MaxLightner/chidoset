import test from 'node:test';
import assert from 'node:assert/strict';
import {showroomProducts} from '../cloud-product-registry.js';
const rows=[{id:'dec',company_id:'DEC',catalog_index:2002,status:'live',active:true},{id:'gen',company_id:null,catalog_index:22,status:'live',active:true},{id:'rug',company_id:null,catalog_index:31,status:'live',active:true,metadata:{chido_placement_kind:'accessory',show_all_companies:true}},{id:'other',company_id:'OTHER',catalog_index:2003,status:'live',active:true},{id:'private-rug',company_id:null,catalog_index:99,status:'live',active:true,metadata:{chido_placement_kind:'accessory'}},{id:'archived',company_id:'DEC',catalog_index:2004,status:'archived',active:false}];
test('catalog includes General while excluding private products of other companies',()=>assert.deepEqual(showroomProducts(rows,{companyId:'DEC'}).map(p=>p.catalog_index),[2002,22,31,99]));
test('catalog preserves General for the legacy demo and not private customer models',()=>assert.deepEqual(showroomProducts(rows,{companyId:'DEMO',sets:[{products:[rows[1]]}]}).map(p=>p.catalog_index),[22,31,99]));

test('General-owned new and standalone models enter the catalog while requested models never do',()=>{
 const samples=[{id:'bed',company_id:'GEN-id',companies:{code:'GEN'},catalog_index:2016,active:true,status:'live'},{id:'chair',company_id:'DEC',catalog_index:2017,active:true,status:'live',metadata:{chido_placement_kind:'standalone',catalog_category:'office'}},{id:'pending',company_id:null,catalog_index:2018,active:false,status:'requested'},{id:'private',company_id:'OTHER',companies:{code:'OTHER'},catalog_index:2019,active:true,status:'live'}];
 assert.deepEqual(showroomProducts(samples,{companyId:'DEC'}).map(p=>p.catalog_index),[2016,2017]);
});
