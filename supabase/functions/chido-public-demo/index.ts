import {createClient} from "npm:@supabase/supabase-js@2.119.0";
const url=Deno.env.get("SUPABASE_URL")!,secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
const GEN="07767322-82c4-4903-9acd-85dca1d9ddfb";
const productFields="id,company_id,product_code,catalog_index,name,category,asset_path,thumbnail_path,live_glb_path,live_thumb_path,glb_hash,size_m,metadata,status,active";
const familyFields="id,code,name,kind,scope,group_name,manufacturer,normal_path,roughness_path,tile_cm,roughness_factor,metalness_factor,sheen_factor,normal_scale,content_hash,palette_path,palette_hash,palette_count,palette_bounds,kalite_revision,updated_at,material_swatches(code,name,hex_color,albedo_path,thumb_path,legacy_albedo_path,legacy_thumb_path,legacy_source,file_hash,active,sort_order,deleted_at),material_json_path,material_json_hash,show_all_companies";
const path=(v:unknown)=>typeof v==="string"?v.replace(/^storage:\/\/chido-assets\//,""):"";
const safe=(p:string)=>/^(models\/GEN\/|images\/|materials\/)/.test(p)&&!p.includes("..")&&!p.includes("\\")&&!p.includes("://");
const paths=(p:any)=>[p.live_glb_path,p.asset_path,p.live_thumb_path,p.thumbnail_path].map(path).filter(safe);
const materialPaths=(f:any)=>[f.normal_path,f.roughness_path,f.palette_path,f.material_json_path,...f.material_swatches.flatMap((s:any)=>[s.albedo_path,s.thumb_path,s.legacy_albedo_path,s.legacy_thumb_path])].map(path).filter(safe);
function checked(r:any){if(r.error)throw Error("Catalog query failed");return r.data||[];}
async function catalog(){
 const [pr,sr,fr]=await Promise.all([
  db.from("products").select(productFields).or("company_id.eq."+GEN+",company_id.is.null").eq("status","live").eq("active",true).order("catalog_index"),
  db.from("sets").select("id,company_id,name,category,description,created_at,set_products(sort_order,product_id)").eq("company_id",GEN).eq("status","published").order("created_at"),
  db.from("material_families").select(familyFields).eq("active",true).eq("scope","shared").eq("show_all_companies",true)
 ]);
 const products=checked(pr).filter((p:any)=>[p.live_glb_path,p.asset_path].map(path).some((p:string)=>p.startsWith("models/GEN/")||p.startsWith("assets/chido/")||p.startsWith("assets/library/")));
 const allowedMetadata=["category","catalog_category","chido_placement_kind","accessory_category","show_all_companies","set_quantity","material_slots","material_roles","default_materials"];
 for(const p of products){p.metadata=Object.fromEntries(Object.entries(p.metadata||{}).filter(([k])=>allowedMetadata.includes(k)));}
 const byId=new Map(products.map((p:any)=>[p.id,p]));
 const sets=checked(sr).map((s:any)=>({id:s.id,company_id:GEN,name:s.name,category:s.category,description:s.description,created_at:s.created_at,catalog_scope:"general",products:(s.set_products||[]).sort((a:any,b:any)=>a.sort_order-b.sort_order).map((x:any)=>byId.get(x.product_id)).filter((p:any)=>p&&!["accessory","standalone"].includes(p.metadata?.chido_placement_kind)),layouts:[],colorways:[]})).filter((s:any)=>s.products.length);
 const families=checked(fr).map((f:any)=>({...f,material_swatches:(f.material_swatches||[]).filter((s:any)=>s.active!==false&&!s.deleted_at)}));
 return {products,sets,families};
}
let memo:Awaited<ReturnType<typeof catalog>>|undefined, at=0,pendingCatalog:Promise<Awaited<ReturnType<typeof catalog>>>|undefined;
async function current(){if(memo&&Date.now()-at<30000)return memo;if(!pendingCatalog)pendingCatalog=catalog().then(result=>{memo=result;at=Date.now();return result;}).finally(()=>{pendingCatalog=undefined;});return pendingCatalog;}
let signedCatalogs=new Map<boolean,{at:number,data:any,source:Awaited<ReturnType<typeof catalog>>}>();
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"";
 const headers={"Access-Control-Allow-Origin":origin==="https://chidoset.ir"||origin==="https://app.chidoset.ir"?origin:"https://chidoset.ir","Vary":"Origin","Access-Control-Allow-Headers":"apikey, authorization, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{headers});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 // Public demo is intentionally read-only, with exact catalog-path allowlisting.
 const publicKey=Deno.env.get("SUPABASE_ANON_KEY");
 const supplied=req.headers.get("apikey")||"";
 if(publicKey&&supplied!==publicKey&&!supplied.startsWith("sb_publishable_"))return json({error:"Invalid public client"},401);
 try{
  const body=await req.json().catch(()=>null);
  if(!body||!["catalog","asset"].includes(body.action))return json({error:"Invalid demo request"},400);
  const data=await current();
  if(body.action==="catalog"){
   const lazy=body.lazyModels===true,cached=signedCatalogs.get(lazy);
   if(cached?.source===data&&Date.now()-cached.at<30000)return json(cached.data);
   const starter=data.sets.find((s:any)=>s.name==="آبتین 1")||data.sets.find((s:any)=>s.category==="living"&&s.products.length>=3)||data.sets[0];
   const starterIds=new Set((starter?.products||[]).map((p:any)=>p.id));
   // Pre-sign previews and the opening arrangement only. Other GLBs are signed on demand.
   const list=[...new Set<string>(data.products.flatMap((p:any)=>lazy?[p.live_thumb_path,p.thumbnail_path,...(starterIds.has(p.id)?[p.live_glb_path||p.asset_path]:[])].map(path).filter(safe):paths(p)))];
   const signed=new Map<string,string>();
   for(let i=0;i<list.length;i+=80){const batch=await db.storage.from("chido-assets").createSignedUrls(list.slice(i,i+80),3600);if(batch.error)throw Error("Signing models failed");for(const item of batch.data||[])if(item.path&&item.signedUrl)signed.set(item.path,item.signedUrl);}
   const products=data.products.map((p:any)=>({...p,asset_url:signed.get(path(p.live_glb_path||p.asset_path))||"",thumbnail_url:signed.get(path(p.live_thumb_path||p.thumbnail_path))||"",signed_at:Date.now()}));
   const byId=new Map(products.map((p:any)=>[p.id,p]));
   const result={...data,products,sets:data.sets.map((s:any)=>({...s,products:s.products.map((p:any)=>byId.get(p.id))}))};
   signedCatalogs.set(lazy,{source:data,at:Date.now(),data:result});return json(result);
  }
  const p=body.path;
  if(typeof p!=="string"||!safe(p)||!data.products.some((x:any)=>paths(x).includes(p))&&!data.families.some((f:any)=>materialPaths(f).includes(p)))return json({error:"Asset not in public demo catalog"},403);
  const signed=await db.storage.from("chido-assets").createSignedUrl(p,3600);
  if(signed.error||!signed.data?.signedUrl)return json({error:"Asset unavailable"},404);
  return json({signedUrl:signed.data.signedUrl});
 }catch(error){console.error("Public demo catalog failed",error instanceof Error?error.name:"Error");return json({error:"کتابخانه دمو فعلاً در دسترس نیست."},503);}
});