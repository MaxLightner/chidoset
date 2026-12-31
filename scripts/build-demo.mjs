// Static artifact exclusively for the procedural sales demo. Do not deploy the app's full dist.
import { mkdir, rm, readFile, writeFile, copyFile } from 'node:fs/promises';
import { resolve, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),out=resolve(root,'dist-demo');
const denied=/^(?:app(?:-bootstrap)?\.js|chido-cloud\.js|account-login\.js|login\.js|auth-storage\.js|central(?:-service)?\.js|company(?:-service|-studio)?\.js|chido-sw\.js|offline-store\.js|offline-ui\.js|portal\.js|guest\.js|vendor\/supabase.*)$/;
const moduleFiles=new Set();
const stubs={
 'backend-config.js':"// Demo only: no production origin or key.\nexport const ASSET_BASE_URL='';export const SUPABASE_URL='https://invalid.invalid';\n",
 'model-asset-cache.js':"// Demo only: no signed URLs, remote fetch, credentials or persistent cache.\nfunction local(u){const url=new URL(u,location.href);if(url.origin!==location.origin)throw Error('External assets disabled in demo');return url.href;}\nexport const modelCacheKey=local;export const textureCacheKey=local;export async function fetchAsset(u,o={}){return fetch(local(u),{...o,credentials:'omit'});}export async function loadModelBytes(u,progress=()=>{}){const r=await fetchAsset(u);if(!r.ok)throw Error('Sample unavailable');const b=await r.arrayBuffer();progress({loaded:b.byteLength,total:b.byteLength,progress:1});return b;}export async function loadTextureBlob(u){const r=await fetchAsset(u);if(!r.ok)throw Error('Sample unavailable');return r.blob();}\n",
 'runtime-health.js':"// Demo: no persistent diagnostics storage.\nexport function recordRuntime(){};export function recordRuntimeError(){};export function installRuntimeDiagnostics(){};export const runtimeHealth=()=>({});\n",
 'asset-library.js':"// Demo: no user or product catalog data.\nexport const assetPath=()=>null;export const librarySwatch=()=>null;export const librarySwatchThumbnail=()=>null;export const libraryModel=()=>null;export const libraryHidden=()=>false;export const libraryThumbnail=()=>null;export const publicLibraryCatalogIndexes=()=>[];export const loadAssetLibrary=async()=>0;\n"
};
async function write(rel,data){const target=resolve(out,rel);if(!target.startsWith(out+sep))throw Error('Path escaped output');await mkdir(dirname(target),{recursive:true});await writeFile(target,data);}
async function visit(rel){
 if(moduleFiles.has(rel))return;
 if(denied.test(rel))throw Error('Production module forbidden: '+rel);
 moduleFiles.add(rel);
 let source=stubs[rel]??await readFile(resolve(root,rel),'utf8');
 if(rel==='environment-hdr.js')source=source.replace(/,\s*'https:\/\/showroom\.silktouchjoinery\.com\.au\/models\/1\.hdr'/,'');
 // Match ESM static import/export declarations; dynamic cloud paths are not copied,
 // and the only reachable model/cache implementation is the safe local stub.
 for(const m of source.matchAll(/(?:^|[;\n])\s*(?:import\s+(?:[^;'"]*?\s+from\s+)?|export\s+(?:\*|\{[^}]*\})\s+from\s+)['"]([^'"]+)['"]/g)){
   const spec=m[1];if(!spec.startsWith('.'))throw Error('Non-local module: '+spec);
   const target=relative(root,resolve(root,dirname(rel),spec.split('?')[0])).replaceAll('\\','/');
   if(target.startsWith('..'))throw Error('Module escapes root');await visit(target);
 }
 await write(rel,source);
}
await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
await visit('demo.js');
const html=await readFile(resolve(root,'demo.html'),'utf8');
await write('index.html',html);await write('demo.html',html);
for(const name of ['demo.css','assets/lighting/1.hdr','website/arcore-devices.json']){
 const target=resolve(out,name);await mkdir(dirname(target),{recursive:true});await copyFile(resolve(root,name),target);
}
await write('.nojekyll','');
await write('404.html','<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>دموی چیدو</title><p>صفحه پیدا نشد. <a href="./">بازگشت به دمو</a></p></html>');
console.log('Standalone demo modules:',[...moduleFiles].sort().join(', '));
