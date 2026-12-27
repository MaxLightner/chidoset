import {SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY} from './backend-config.js';
import {registerCloudMaterials} from './cloud-product-registry.js';
const endpoint=SUPABASE_URL+'/functions/v1/chido-public-demo';
export const DEMO_MEMBER={id:'public-demo',company_id:'public-demo',role:'demo',display_name:'نسخه دمو',company:{name:'چیدو',code:'GEN'},user:{id:'public-demo'}};
let data,pending;const signed=new Map(),signing=new Map();
async function request(action,extra={}){
 const response=await fetch(endpoint,{method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},credentials:'omit',body:JSON.stringify({action,...extra})});
 const body=await response.json().catch(()=>null);if(!response.ok||!body)throw Error(body?.error||'دریافت کتابخانه دمو ناموفق بود');return body;
}
export async function demoCatalog({force=false}={}){
 if(pending)return pending;if(data&&!force)return data;
 pending=request('catalog',{lazyModels:true}).then(result=>{if(!Array.isArray(result.products)||!Array.isArray(result.sets)||!Array.isArray(result.families))throw Error('کتابخانه دمو معتبر نیست');data=result;for(const p of result.products)for(const url of [p.asset_url,p.thumbnail_url])if(url?.startsWith('https:')){const u=new URL(url);signed.set(decodeURIComponent(u.pathname.replace('/storage/v1/object/sign/chido-assets/','')),{url,until:Date.now()+3300000});}registerCloudMaterials(result.families,{owner:'public-demo'});return data;}).finally(()=>pending=null);
 return pending;
}
export async function demoSignPath(path){
 const old=signed.get(path);if(old?.until>Date.now())return old.url;
 if(signing.has(path))return signing.get(path);
 const task=request('asset',{path}).then(r=>{const u=new URL(r.signedUrl);if(u.origin!==new URL(SUPABASE_URL).origin||decodeURIComponent(u.pathname)!=='/storage/v1/object/sign/chido-assets/'+path)throw Error('لینک دمو نامعتبر است');signed.set(path,{url:u.href,until:Date.now()+3300000});return u.href;}).finally(()=>signing.delete(path));
 signing.set(path,task);return task;
}
export async function demoFetchAsset(url,options={}){
 const u=new URL(url,location.href),prefix='/storage/v1/object/sign/chido-assets/';
 if(u.origin!==new URL(SUPABASE_URL).origin||!u.pathname.startsWith(prefix))return fetch(u.href,options);
 const p=decodeURIComponent(u.pathname.slice(prefix.length));
 let target=new URL(await demoSignPath(p));if(u.searchParams.has('v'))target.searchParams.set('v',u.searchParams.get('v'));
 let response=await fetch(target.href,{...options,credentials:'omit'});
 if([400,401,403].includes(response.status)){signed.delete(p);target=new URL(await demoSignPath(p));if(u.searchParams.has('v'))target.searchParams.set('v',u.searchParams.get('v'));response=await fetch(target.href,{...options,credentials:'omit'});}
 return response;
}
export async function demoMaterialCatalog(onCatalog){
 const result=await demoCatalog();registerCloudMaterials(result.families,{owner:'public-demo',preserveUnavailable:true});onCatalog?.();
 const families=await Promise.all(result.families.map(async f=>{if(!f.material_json_path)return f;try{const path=String(f.material_json_path).replace(/^storage:\/\/chido-assets\//,'');const response=await fetch(await demoSignPath(path));if(!response.ok)return f;const json=await response.json();if(json.schema!==1||json.code!==f.code||json.kind!==f.kind||!Array.isArray(json.slots)||json.slots.length!==Number(json.count)||json.slots.length>100||!json.settings)return f;return {...f,kalite_json:json};}catch{return f;}}));
 registerCloudMaterials(families,{owner:'public-demo',preserveUnavailable:true});onCatalog?.();return families;
}
// A real set is arranged using the existing set controller, not a second rendering engine.
export function demoStarter(sets){
 const set=sets.find(s=>s.name==='آبتین 1')||sets.find(s=>s.category==='living'&&s.products.length>=3)||sets[0];
 if(!set)return null;
 if(set.name!=='آبتین 1')return set;
 const poses={2021:[0,-1.7,0],2022:[-2.1,.25,Math.PI/2],2023:[2,.15,0],2024:[0,.65,0]};
 const items=set.products.map((p,i)=>{const [x,z,r]=poses[p.catalog_index]||[i*2.5,0,0];return {index:p.catalog_index,position:[x,(p.size_m?.[1]||.85)/2,z],rotation:r,size:p.size_m,slot:p.catalog_index+':1'};});
 return {...set,layouts:[{id:'demo-initial',status:'published',name:'چیدمان نمونه',scene_state:{setPresetVersion:2,referenceFrame:'set-controller',items}}]};
}
