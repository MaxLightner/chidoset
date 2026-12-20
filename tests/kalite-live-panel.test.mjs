import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildMaterialPalettes,mountMaterialPalette,paletteDisplayIndex} from '../fabric-palette-preview.js';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('open always requests the current catalogue with existing membership; publishes metadata before JSON',()=>{
 const panel=read('material-panel.js'),cloud=read('chido-cloud.js');
 assert.match(panel,/refreshCloudMaterialsV3\(\{membership,onCatalog:/);
 const refresh=cloud.slice(cloud.indexOf('export function refreshCloudMaterialsV3'),cloud.indexOf('export async function loadUnifiedCatalogV3'));
 assert.doesNotMatch(refresh,/signCatalogAssets\(/);
 assert.match(refresh,/registerCloudMaterials\(metadata/);
 assert.ok(refresh.indexOf('onCatalog?.();')<refresh.indexOf('const withJson='));
});
test('one continuous strip, ten visible samples, exact first-to-last drag; tabs do not apply textures',async()=>{
 class Node {
  constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.style={setProperty(k,v){this[k]=v;}};this.attrs={};this.events={};this.classList={toggle(){}};this.isConnected=true;this.scrollLeft=0;this.offsetWidth=1080;this.clientWidth=360;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(k,fn){this.events[k]=fn;}
  getContext(){return {drawImage(){},fillRect(){}};}
  setPointerCapture(){}
  getBoundingClientRect(){return {left:0,right:this.offsetWidth,width:this.offsetWidth};}
  fire(k,args={}){this.events[k]?.({preventDefault(){},stopPropagation(){},pointerType:'mouse',button:0,pointerId:1,...args});}
 }
 const saved={document:globalThis.document,Image:globalThis.Image,location:globalThis.location,requestAnimationFrame:globalThis.requestAnimationFrame,cancelAnimationFrame:globalThis.cancelAnimationFrame};
 globalThis.document={createElement:t=>new Node(t),getElementById:()=>null,head:new Node('head')};
 globalThis.location={href:'https://chidoset.ir/'};
 globalThis.requestAnimationFrame=()=>1;globalThis.cancelAnimationFrame=()=>{};
 globalThis.Image=class extends Node { constructor(){super('img');this.width=1800;this.height=100;}set src(value){this._src=value;queueMicrotask(()=>this.onload?.());} };
 try{
  const f=(code,count)=>({code,name:code,kind:'fabric',paletteUrl:'https://chidoset.ir/strip.jpg',paletteCount:count,swatches:Array.from({length:count},(_,i)=>({code:code+'-'+String(i+1).padStart(2,'0'),name:String(i+1),albedoUrl:'map.jpg',thumbUrl:'thumb.jpg'}))});
  const host=new Node('host'),applied=[];
  const view=mountMaterialPalette(host,{},0,buildMaterialPalettes('fabric',[f('a',3)]),'پارچه',{onSelect:async code=>{applied.push(code);return true;}});
  const panel=host.children[0],tabs=panel.children[0],rail=panel.children[1],track=rail.children[0];
  view.update(buildMaterialPalettes('fabric',[f('a',3),f('b',18)]));
  assert.equal(tabs.children.length,2);
  tabs.children[1].fire('click');
  assert.equal(rail.children.length,1);assert.equal(track.children[0].tagName,'canvas');
  assert.equal(track.children.length,2);assert.equal(track.style.width,'180%');
  assert.deepEqual(applied,[]);
  track.fire('pointerdown',{clientX:5});track.fire('pointermove',{clientX:1075});track.fire('pointerup',{clientX:1075});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(applied,['cloud:b-01','cloud:b-18']);
  assert.equal(track.dataset.swatchId,'cloud:b-18');
  assert.equal(track.attrs['aria-valuenow'],'18');
  for(let i=0;i<18;i++)assert.equal(paletteDisplayIndex(18,i*60+30,1080),i);
 }finally{Object.assign(globalThis,saved);}
});

