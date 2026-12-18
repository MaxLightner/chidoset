import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildMaterialPalettes,mountMaterialPalette} from '../fabric-palette-preview.js';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('opening a palette refreshes independently and every catalog response updates the panel',()=>{
 const panel=read('material-panel.js'),cloud=read('chido-cloud.js');
 assert.match(panel,/refreshCloudMaterialsV3\(\{onCatalog:/);
 assert.doesNotMatch(panel,/!host\.contains\(document\.activeElement\)|!serial&&/);
 const refresh=cloud.slice(cloud.indexOf('export function refreshCloudMaterialsV3'),cloud.indexOf('export async function loadUnifiedCatalogV3'));
 assert.doesNotMatch(refresh,/signCatalogAssets\(/);
 assert.match(refresh,/registerCloudMaterials\(metadata/);
 assert.ok(refresh.indexOf('notifyKaliteCatalog();')<refresh.indexOf('const withJson='));
});
test('18 colors retain distinct codes and the family tab does not apply a texture',async()=>{
 class Node {
  constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.style={};this.attrs={};this.events={};this.classList={add(){},remove(){}};this.isConnected=true;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(k,fn){this.events[k]=fn;}
  getContext(){return {drawImage(){}};}
  fire(k){this.events[k]?.({});}
 }
 const oldDoc=globalThis.document,oldImage=globalThis.Image,oldLocation=globalThis.location;
 globalThis.document={createElement:t=>new Node(t),getElementById:()=>null,head:new Node('head')};
 globalThis.location={href:'https://chidoset.ir/'};
 globalThis.Image=class extends Node { constructor(){super('img');this.width=1800;this.height=100;}set src(value){this._src=value;queueMicrotask(()=>this.onload?.());} };
 try{
  const f=(code,count)=>({code,name:code,kind:'fabric',paletteUrl:'https://chidoset.ir/strip.jpg',paletteCount:count,swatches:Array.from({length:count},(_,i)=>({code:code+'-'+String(i+1).padStart(2,'0'),name:String(i+1),albedoUrl:'map.jpg',thumbUrl:'thumb.jpg'}))});
  const host=new Node('host'),applied=[];
  const initial=buildMaterialPalettes('fabric',[f('a',3)]);
  const view=mountMaterialPalette(host,{},0,initial,'پارچه',{onSelect:async code=>{applied.push(code);return true;}});
  const panel=host.children[0],tabs=panel.children[0],rail=panel.children[1];
  view.update(buildMaterialPalettes('fabric',[f('a',3),f('b',18)]));
  assert.equal(tabs.children.length,2);
  tabs.children[1].fire('click');
  assert.equal(rail.children.length,18);
  assert.deepEqual(applied,[]);
  rail.children[17].fire('click');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(applied,['cloud:b-18']);
  assert.equal(rail.children[17].attrs['aria-pressed'],'true');
  assert.equal(rail.children[0].attrs['aria-pressed'],'false');
 }finally{globalThis.document=oldDoc;globalThis.Image=oldImage;globalThis.location=oldLocation;}
});
