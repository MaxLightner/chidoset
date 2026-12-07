import test from 'node:test';
import assert from 'node:assert/strict';
import {FABRIC_PALETTES,paletteBounds,paletteIndex} from '../fabric-palette-preview.js';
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
