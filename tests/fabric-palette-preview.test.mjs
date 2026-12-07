import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMaterialPalettes,paletteBounds,paletteIndex} from '../fabric-palette-preview.js';
const family=(code,count,kind='fabric')=>({code,name:code,kind,paletteCount:count,paletteUrl:'test.webp',swatches:Array.from({length:count},(_,i)=>({code:code+'-'+String(i+1).padStart(2,'0'),name:String(i+1),thumbUrl:'thumb.jpg',albedoUrl:i===1?'':'map.jpg'})).reverse()});
test('studio family sizes and stable codes',()=>{
 const groups=buildMaterialPalettes('fabric',[family('SHD-FAB-002',9),family('SHD-FAB-003',7),family('SHD-FAB-004',4)]);
 assert.deepEqual(groups.map(g=>g.count),[9,7,4]);
 for(const g of groups){assert.equal(g.mode,'horizontal');const b=paletteBounds(g);
  assert.equal(paletteIndex(g,1),g.count-1);
  for(let i=0;i<g.count;i++){assert.equal(paletteIndex(g,(b[i]+b[i+1])/2),i);assert.equal(g.samples[i].id,'cloud:'+g.id+'-'+String(i+1).padStart(2,'0'));}
  assert.equal(g.samples[1].source,null);
 }
});
test('invalid strip count, deleted slot or bounds must not mis-map',()=>{
 const f=family('SHD-WOD-002',4,'wood');f.swatches.pop();
 const [g]=buildMaterialPalettes('wood',[f]);assert.equal(g.mode,'individual');
 assert.deepEqual(paletteBounds({count:2,bounds:[0,.8,.7]}),[0,.5,1]);
 assert.deepEqual(paletteBounds({count:2,bounds:[0,.2,1]}),[0,.2,1]);
});
test('legacy and uploaded materials both use actual images',()=>{
 const f=family('SHD-WOD-002',2,'wood');f.paletteUrl='';
 const groups=buildMaterialPalettes('wood',[f],[{source:'wood:oak',label:'Oak',url:'oak.jpg'}]);
 assert.equal(groups[0].mode,'individual');assert.equal(groups[1].samples[0].source,'wood:oak');
});
