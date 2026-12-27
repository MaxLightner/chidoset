import {createClient} from "npm:@supabase/supabase-js@2.119.0";
import {p256} from "npm:@noble/curves@1.8.2/p256";
import {verifiedLease} from "./access.js";
const url=Deno.env.get("SUPABASE_URL")!,secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
const enc=new TextEncoder();
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store","Content-Type":"application/json"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:cors});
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

// Model signing accepts only the device's existing signed lease and exact live model paths.
const normalPath=(v:unknown)=>typeof v==="string"?v.replace(/^storage:\/\/chido-assets\//,""):"";
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const body=await req.json().catch(()=>null),path=body?.path;
  if(body?.action!=="asset"||typeof path!=="string"||path.length>900||!path.startsWith("models/")||!path.toLowerCase().endsWith(".glb")||path.includes("..")||path.includes("//")||path.includes("\\")||path.includes("\0"))return json({error:"Invalid model request"},400);
  const key=await trustedVerifier();
  const lease=await verifiedLease(body,(bytes:Uint8Array,sig:Uint8Array)=>crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,sig,bytes));
  if(!lease)return json({error:"مجوز ۳۰ روزهٔ دستگاه معتبر نیست."},401);
  const claimed=lease.membership,companyId=claimed.company_id;
  const [m,subscriptions,account,branch,general,live,legacy]=await Promise.all([
   admin.from("company_memberships").select("id,user_id,company_id,branch_id,role,status,companies(id,status,subscription_active,archived)").eq("id",claimed.id).eq("user_id",claimed.user.id).eq("company_id",companyId).eq("status","active").maybeSingle(),
   admin.from("subscriptions").select("status,starts_at,ends_at").eq("company_id",companyId),
   admin.auth.admin.getUserById(claimed.user.id),
   claimed.branch_id?admin.from("branches").select("status").eq("id",claimed.branch_id).eq("company_id",companyId).maybeSingle():Promise.resolve({data:null,error:null}),
   admin.from("companies").select("id").eq("code","GEN").maybeSingle(),
   admin.from("products").select("id,company_id,live_glb_path,asset_path").eq("status","live").eq("active",true).eq("live_glb_path",path),
   admin.from("products").select("id,company_id,live_glb_path,asset_path").eq("status","live").eq("active",true).eq("asset_path","storage://chido-assets/"+path)
  ]);
  if(m.error||subscriptions.error||branch.error||general.error||live.error||legacy.error)return json({error:"بررسی دسترسی مدل ناموفق بود."},503);
  const row=m.data,company=row?.companies as any,user=account.data?.user,now=Date.now();
  if(account.error||!user||(user.banned_until&&Date.parse(user.banned_until)>now)||!row||row.role!==claimed.role||(row.branch_id||null)!==(claimed.branch_id||null)||!company||company.status!=="active"||company.archived||company.subscription_active!==true||(claimed.branch_id&&branch.data?.status!=="active"))return json({error:"دسترسی فعلی حساب به مدل مجاز نیست."},403);
  const current=(subscriptions.data||[]).filter(s=>["active","trial"].includes(s.status)&&Date.parse(s.starts_at)<=now&&Date.parse(s.ends_at)>now);
  if(subscriptions.data?.length&&!current.length)return json({error:"اشتراک حساب فعال نیست."},403);
  // Match the current live revision only; never sign pending, archived or another company's models.
  const allowed=[...(live.data||[]),...(legacy.data||[])].some(p=>normalPath(p.live_glb_path||p.asset_path)===path&&(p.company_id===null||p.company_id===companyId||p.company_id===general.data?.id));
  if(!allowed)return json({error:"این مدل جزء کتابخانه مجاز حساب نیست."},403);
  const signed=await admin.storage.from("chido-assets").createSignedUrl(path,300);
  if(signed.error||!signed.data?.signedUrl)return json({error:"فایل مدل در سرور موجود نیست."},404);
  return json({signedUrl:signed.data.signedUrl});
 }catch(error){console.error("Model signing failed",error instanceof Error?error.name:"Error");return json({error:"سرویس دریافت مدل موقتاً در دسترس نیست."},503);}
});
