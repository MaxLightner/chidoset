import {createClient} from "npm:@supabase/supabase-js@2.119.0";
import {p256} from "npm:@noble/curves@1.8.2/p256";
import {verifiedLease,authorizedFamilies,materialPathAllowed} from "./access.js";
const url=Deno.env.get("SUPABASE_URL")!,secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
const enc=new TextEncoder();
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store","Content-Type":"application/json"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:cors});
const fields='id,code,name,kind,scope,owner_company_id,group_name,manufacturer,normal_path,roughness_path,tile_cm,roughness_factor,metalness_factor,sheen_factor,normal_scale,content_hash,palette_path,palette_hash,palette_count,palette_bounds,kalite_revision,updated_at,material_swatches(code,name,hex_color,albedo_path,thumb_path,legacy_albedo_path,legacy_thumb_path,legacy_source,file_hash,active,sort_order,deleted_at),material_json_path,material_json_hash,show_all_companies,active';
// Exactly the same domain-separated key derivation as chido-offline-lease.
let trustedKey:Promise<CryptoKey>|undefined;
function trustedVerifier(){
 return trustedKey??=(async()=>{
  if(!secret)throw Error("Signing service unavailable");
  const hk=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const raw=new Uint8Array(await crypto.subtle.sign("HMAC",hk,enc.encode("chido/offline-lease/p256/v1")));
  const order=BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
  let n=0n;for(const b of raw)n=(n<<8n)|BigInt(b);
  n=n%(order-1n)+1n;const key=new Uint8Array(32);for(let i=31;i>=0;i--){key[i]=Number(n&255n);n>>=8n;}
  return crypto.subtle.importKey("raw",p256.getPublicKey(key,false),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
 })();
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const body=await req.json().catch(()=>null);
  if(!body||!["catalog","asset"].includes(body.action))return json({error:"Invalid Kalite request"},400);
  const key=await trustedVerifier();
  const lease=await verifiedLease(body,(bytes:Uint8Array,sig:Uint8Array)=>crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,sig,bytes));
  if(!lease)return json({error:"مجوز ۳۰ روزهٔ دستگاه معتبر نیست."},401);
  const claimed=lease.membership,companyId=claimed.company_id;
  // A signed lease does not confer access after the company, membership, user,
  // branch or subscription has been revoked. Never issue a general-purpose JWT.
  const [m,subscriptions,account,branch,rows,links]=await Promise.all([
   admin.from("company_memberships").select("id,user_id,company_id,branch_id,role,status,companies(id,status,subscription_active,archived)").eq("id",claimed.id).eq("user_id",claimed.user.id).eq("company_id",companyId).eq("status","active").maybeSingle(),
   admin.from("subscriptions").select("status,starts_at,ends_at").eq("company_id",companyId),
   admin.auth.admin.getUserById(claimed.user.id),
   claimed.branch_id?admin.from("branches").select("status").eq("id",claimed.branch_id).eq("company_id",companyId).maybeSingle():Promise.resolve({data:null,error:null}),
   admin.from("material_families").select(fields).eq("active",true).or("scope.eq.shared,and(scope.eq.company,owner_company_id.eq."+companyId+")"),
   admin.from("company_materials").select("family_id").eq("company_id",companyId)
  ]);
  if(m.error||subscriptions.error||branch.error||rows.error||links.error)return json({error:"بررسی اطلاعات سرور کالیته ناموفق بود."},503);
  const row=m.data,company=row?.companies as any,user=account.data?.user,now=Date.now();
  if(account.error||!user||(user.banned_until&&Date.parse(user.banned_until)>now)||!row||row.role!==claimed.role||(row.branch_id||null)!==(claimed.branch_id||null)||!company||company.status!=="active"||company.archived||company.subscription_active!==true||(claimed.branch_id&&branch.data?.status!=="active"))return json({error:"دسترسی فعلی حساب به کالیته مجاز نیست."},403);
  const current=(subscriptions.data||[]).filter(s=>["active","trial"].includes(s.status)&&Date.parse(s.starts_at)<=now&&Date.parse(s.ends_at)>now);
  if(subscriptions.data?.length&&!current.length)return json({error:"اشتراک حساب فعال نیست."},403);
  const families=authorizedFamilies(rows.data||[],links.data||[],companyId);
  if(body.action==="catalog")return json({families,links:(links.data||[])});
  if(!materialPathAllowed(families,body.path))return json({error:"این فایل جزء کالیته‌های مجاز حساب نیست."},403);
  // The URL is short-lived and confined to one registered, authorized material file.
  const signed=await admin.storage.from("chido-assets").createSignedUrl(body.path,300);
  if(signed.error||!signed.data?.signedUrl)return json({error:"فایل کالیته در سرور موجود نیست."},404);
  return json({signedUrl:signed.data.signedUrl});
 }catch(error){console.error("Kalite service failed",error instanceof Error?error.name:"Error");return json({error:"سرویس کالیته موقتاً در دسترس نیست."},503);}
});
