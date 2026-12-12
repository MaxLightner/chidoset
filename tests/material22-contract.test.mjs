import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import {configureMeshes} from '../imported-models.js';
import {applyMaterialSlot,applyRoleMaterial,modelMaterialSlots} from '../material-roles.js?v=20261213material22';
import {registerCloudMaterials} from '../cloud-product-registry.js';

function model(withUV2=true){
 const root=new THREE.Group(),geometry=new THREE.PlaneGeometry(1.4,.7);
 if(withUV2)geometry.setAttribute('uv1',new THREE.Float32BufferAttribute([0,0,2,0,0,1,2,1],2));
 const map=new THREE.Texture(),normal=new THREE.Texture(),roughness=new THREE.Texture();
 const material=new THREE.MeshStandardMaterial({name:'Fabric',map,normalMap:normal,roughnessMap:roughness});
 material.userData.chido_material_role='fabric';root.add(new THREE.Mesh(geometry,material));
 configureMeshes(root,22);
 return {root,node:root.children[0],map,normal,roughness};
}
function shaderOf(m){
 const shader={uniforms:{},vertexShader:'#include <common>\n#include <uv_vertex>',fragmentShader:'#include <common>\n#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>'};
 m.onBeforeCompile(shader);return shader;
}
test('material22 preserves authored GLB maps and physical UV2 exactly',()=>{
 const {node,map,normal,roughness}=model();
 assert.equal(node.material.map,map);assert.equal(node.material.normalMap,normal);assert.equal(node.material.roughnessMap,roughness);
 assert.equal(node.geometry.getAttribute('chidoTileUv'),node.geometry.getAttribute('uv1'));
 assert.equal(Math.max(...node.geometry.getAttribute('uv1').array),2);
});
test('material22 rejects texture replacement without UV2 but preserves the original and allows solid color',async()=>{
 const {root,node,map}=model(false);
 await assert.rejects(applyMaterialSlot(root,0,{source:'fabric:dark'}),/UV_COLOR/);
 assert.equal(node.material.map,map);
 assert.equal(await applyMaterialSlot(root,0,{source:'surface:black'}),true);
 assert.equal(node.material.map,null);
 assert.equal(await applyMaterialSlot(root,0,null),true);assert.equal(node.material.map,map);
});
test('material22 applies color before independent detail maps, ignores failed maps and resets to authored maps',async()=>{
 const oldFetch=globalThis.fetch,oldLoad=THREE.TextureLoader.prototype.load;
 let releaseNormal;
 const normalPending=new Promise(resolve=>{releaseNormal=resolve;});
 globalThis.fetch=async url=>{
  if(url.includes('normal'))return normalPending;
  if(url.includes('roughness'))throw Error('offline roughness');
  return new Response(new Blob(['texture'],{type:'image/png'}),{headers:{'content-type':'image/png'}});
 };
 THREE.TextureLoader.prototype.load=function(url,ok){const t=new THREE.Texture({width:1,height:1});queueMicrotask(()=>ok(t));return t;};
 registerCloudMaterials([{code:'TEST',name:'Test',kind:'fabric',tile_cm:35,normal_url:'https://example.test/normal.png',roughness_url:'https://example.test/roughness.png',material_swatches:[{code:'TEST-1',name:'Test',albedo_url:'https://example.test/albedo.png'}]}]);
 try{
  const {root,node,map,normal,roughness}=model();
  assert.equal(await applyMaterialSlot(root,0,{source:'cloud:TEST-1'}),true);
  const shader=shaderOf(node.material);
  assert.match(shader.fragmentShader,/texture2D\(chidoRoleMap,vChidoTileUv\)/);
  assert.doesNotMatch(shader.fragmentShader,/chidoTileScale/);
  assert.equal(shader.uniforms.chidoFamilyNormalStrength.value,0);
  assert.equal(node.material.normalMap,normal);assert.equal(node.material.roughnessMap,roughness);
  releaseNormal(new Response(new Blob(['normal'],{type:'image/png'}),{headers:{'content-type':'image/png'}}));
  for(let n=0;n<10&&shader.uniforms.chidoFamilyNormalStrength.value===0;n++)await new Promise(r=>setTimeout(r,5));
  assert.equal(shader.uniforms.chidoFamilyNormalStrength.value,1);
  assert.equal(shader.uniforms.chidoFamilyRoughnessStrength.value,0);
  assert.equal(await applyRoleMaterial(root,'fabric',null),true);
  assert.equal(node.material.map,map);assert.equal(node.material.normalMap,normal);assert.equal(node.material.roughnessMap,roughness);
 }finally{globalThis.fetch=oldFetch;THREE.TextureLoader.prototype.load=oldLoad;registerCloudMaterials([]);}
});
test('material22 does not classify an unknown authored material as wood',()=>{
 const {root,node}=model();node.material.name='Unknown';delete node.material.userData.chido_material_role;
 assert.equal(modelMaterialSlots(root)[0].role,null);
});
