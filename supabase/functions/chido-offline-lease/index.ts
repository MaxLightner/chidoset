import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { p256 } from "npm:@noble/curves@1.8.2/p256";
const url=Deno.env.get("SUPABASE_URL")!, secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!;
const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
const enc=new TextEncoder();
const DAY=86400000;
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Cache-Control":"no-store"};
function json(data:unknown,status=200){return new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});}
const b64=(a:Uint8Array)=>btoa(String.fromCharCode(...a)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
async function signingKey(){
 if(!secret)throw Error("Signing service unavailable");
 // Domain-separated deterministic key; never disclose the service credential.
 // Rotating the project service key invalidates previously issued grants.
 const hk=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const raw=new Uint8Array(await crypto.subtle.sign("HMAC",hk,enc.encode("chido/offline-lease/p256/v1")));
 const order=BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
 let n=0n;for(const b of raw)n=(n<<8n)|BigInt(b);
 n=n%(order-1n)+1n;const key=new Uint8Array(32);for(let i=31;i>=0;i--){key[i]=Number(n&255n);n>>=8n;}
 return key;
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 try{
  const key=await signingKey(),publicKey=b64(p256.getPublicKey(key,false));
  if(req.method==="GET")return json({publicKey,algorithm:"ES256",version:1});
  if(req.method!=="POST")return json({error:"Method not allowed"},405);
  const token=req.headers.get("Authorization")?.replace(/^Bearer\s+/i,"")||"";
  if(!token)return json({error:"Authentication required"},401);
  const {data:{user},error}=await auth.auth.getUser(token);
  if(error||!user)return json({error:"Authentication required"},401);
  const body=await req.json().catch(()=>({}));const device=String(body.device||"");
  if(!/^[a-f0-9-]{36}$/i.test(device))return json({error:"Invalid device"},400);
  const m=await admin.from("company_memberships").select("id,user_id,company_id,branch_id,role,status,display_name,companies(id,name,slug,status,subscription_active,archived,max_layouts_per_set,max_colorways_per_set)").eq("user_id",user.id).eq("status","active").maybeSingle();
  if(m.error)return json({error:"Membership validation failed"},503);
  const row=m.data,company=row?.companies as any;
  if(!row||!company||company.status!=="active"||company.archived||company.subscription_active!==true||!["company_admin","branch"].includes(row.role))return json({error:"Offline access not authorized"},403);
  if(row.branch_id){const branch=await admin.from("branches").select("status").eq("id",row.branch_id).eq("company_id",row.company_id).maybeSingle();if(branch.error)return json({error:"Branch validation failed"},503);if(branch.data?.status!=="active")return json({error:"Branch inactive"},403);}
  const subscriptions=await admin.from("subscriptions").select("status,starts_at,ends_at").eq("company_id",row.company_id);
  if(subscriptions.error)return json({error:"Subscription validation failed"},503);
  const now=Date.now(),active=(subscriptions.data||[]).filter(s=>["active","trial"].includes(s.status)&&Date.parse(s.starts_at)<=now&&Date.parse(s.ends_at)>now);
  if(subscriptions.data?.length&&!active.length)return json({error:"Subscription expired"},403);
  const expiry=Math.min(now+30*DAY,active.length?Math.max(...active.map(s=>Date.parse(s.ends_at))):now+30*DAY);
  const payload={version:1,device,issuedAt:now,expiresAt:expiry,membership:{id:row.id,user:{id:user.id},company_id:row.company_id,branch_id:row.branch_id,role:row.role,status:row.status,display_name:row.display_name,company:{name:company.name,slug:company.slug,status:company.status,max_layouts_per_set:company.max_layouts_per_set,max_colorways_per_set:company.max_colorways_per_set}}};
  const bytes=enc.encode(JSON.stringify(payload)),hash=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  return json({payload:b64(bytes),signature:b64(p256.sign(hash,key,{lowS:true}).toCompactRawBytes()),publicKey});
 }catch(error){console.error("Offline lease failed",error instanceof Error?error.name:"Error");return json({error:"Offline lease unavailable"},503);}
});