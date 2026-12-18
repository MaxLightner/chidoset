import {createClient} from "npm:@supabase/supabase-js@2.119.0";
import {p256} from "npm:@noble/curves@1.8.2/p256";
import {verifiedLease} from "./access.js";
const url=Deno.env.get("SUPABASE_URL")!,secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
const enc=new TextEncoder();
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store","Content-Type":"application/json"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:cors});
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

const commands=new Set(["register","status","approve","publish","stop","leave"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const body=await req.json().catch(()=>null);
  if(!body||!commands.has(body.action)||!uuid.test(body.client)||(body.request!=null&&!uuid.test(body.request)))return json({error:"Invalid display command"},400);
  const key=await trustedVerifier();
  const lease=await verifiedLease(body,(bytes:Uint8Array,sig:Uint8Array)=>crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,sig,bytes));
  if(!lease)return json({error:"مجوز حساب دستگاه معتبر نیست."},401);
  const m=lease.membership;
  const {data,error}=await admin.rpc("chido_direct_live_device",{
   p_user:m.user.id,p_member:m.id,p_company:m.company_id,p_branch:m.branch_id||null,p_member_role:m.role,
   p_client:body.client,p_action:body.action,p_request:body.request||null,
   p_scene:body.action==="publish"?body.scene??null:null,p_camera:body.action==="publish"?body.camera??null:null
  });
  if(error){console.warn("Device display command failed",error.code);return json({error:error.code==="42501"?"دسترسی حساب دستگاه مجاز نیست.":"ارتباط نمایش دستگاه برقرار نشد."},error.code==="42501"?403:503);}
  return json(data);
 }catch(error){console.error("Device display service failed",error instanceof Error?error.name:"Error");return json({error:"سرویس نمایش دستگاه موقتاً در دسترس نیست."},503);}
});
