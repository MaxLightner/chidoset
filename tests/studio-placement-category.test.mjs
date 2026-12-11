import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {registerCloudProducts,getCloudProductInfo} from '../cloud-product-registry.js';
test('Studio placement survives the registry and overrides legacy name guesses',()=>{
 registerCloudProducts([{catalog_index:9000,name:'فرش',category:'decor',metadata:{chido_placement_kind:'accessory',accessory_category:'lamp'}}],{unified:true});
 const metadata=getCloudProductInfo(9000).metadata;assert.equal(metadata.accessory_category,'lamp');
 const source=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');const fn=source.match(/function accessoryCategory\(index\)\{[^\n]+\}/)?.[0];assert.ok(fn);
 const classify=new Function('getCloudProduct','getCloudProductInfo','ACCESSORY_TABS','libraryModel','catalogImages','categoryForIndex','isLamp',fn+'; return accessoryCategory;')(()=>null,getCloudProductInfo,[['rug'],['lamp'],['vase'],['sculpture']],()=>null,{},()=> 'rugs',()=>false);
 assert.equal(classify(9000),'lamp');
 registerCloudProducts([{catalog_index:9000,name:'فرش',category:'seating',metadata:{chido_placement_kind:'set'}}],{unified:true});assert.equal(classify(9000),null);
});
