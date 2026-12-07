import test from 'node:test';
import assert from 'node:assert/strict';
import {FABRIC_PALETTES,paletteBounds,paletteIndex,buildWoodPalettes} from '../fabric-palette-preview.js';
test('each family has its own count and boundaries',()=>{
 assert.deepEqual(FABRIC_PALETTES.map(f=>f.count),[9,7,4]);
 for(const family of FABRIC_PALETTES){
  const b=paletteBounds(family);
  assert.equal(b.length,family.count+1);
  assert.equal(paletteIndex(family,-1),0);
  assert.equal(paletteIndex(family,1),family.count-1);
  for(let i=0;i<family.count;i++){assert.equal(paletteIndex(family,(b[i]+b[i+1])/2),i);assert.equal(paletteIndex(family,b[i]),i);}
 }
});

test('wood groups actual library images by family and preserves sample identity',()=>{
 const groups=buildWoodPalettes([
  {code:'oak',name:'Oak',swatches:[{code:'o1',name:'Light',thumbUrl:'oak1.jpg'},{code:'o2',name:'Dark',albedoUrl:'oak2.jpg'}]},
  {code:'walnut',name:'Walnut',swatches:[{code:'w1',name:'Natural',thumbUrl:'walnut1.jpg'}]},
  {code:'empty',name:'Empty',swatches:[{code:'missing'}]}
 ],[{source:'cloud:o1',label:'Duplicate',url:'oak1.jpg'},{source:'wood:black',label:'Dark wood',url:'black.jpg'}]);
 assert.deepEqual(groups.map(f=>f.count),[2,1,1]);
 assert.deepEqual(groups[0].samples.map(s=>s.id),['cloud:o1','cloud:o2']);
 assert.equal(groups[0].samples[1].url,'oak2.jpg');
 assert.equal(paletteIndex(groups[0],.49),0);
 assert.equal(paletteIndex(groups[0],.5),1);
 assert.equal(paletteIndex(groups[1],1),0);
 assert.equal(groups[2].samples[0].id,'wood:black');
});
