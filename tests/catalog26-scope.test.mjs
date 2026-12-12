import test from 'node:test';
import assert from 'node:assert/strict';
import {showroomProducts} from '../cloud-product-registry.js';
const rows=[{id:'dec',company_id:'DEC',catalog_index:2002,status:'live',active:true},{id:'gen',company_id:null,catalog_index:22,status:'live',active:true},{id:'rug',company_id:null,catalog_index:31,status:'live',active:true,metadata:{chido_placement_kind:'accessory',show_all_companies:true}},{id:'other',company_id:'OTHER',catalog_index:2003,status:'live',active:true},{id:'private-rug',company_id:null,catalog_index:99,status:'live',active:true,metadata:{chido_placement_kind:'accessory'}},{id:'archived',company_id:'DEC',catalog_index:2004,status:'archived',active:false}];
test('catalog26 excludes unassigned public furniture and other company products from DEC',()=>assert.deepEqual(showroomProducts(rows,{companyId:'DEC'}).map(p=>p.catalog_index),[2002,31]));
test('catalog26 retains explicitly assigned legacy demo furniture',()=>assert.deepEqual(showroomProducts(rows,{companyId:'DEMO',sets:[{products:[rows[1]]}]}).map(p=>p.catalog_index),[22,31]));
