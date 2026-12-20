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


Deno.serve(req=>{
 if(req.headers.get("upgrade")?.toLowerCase()!=="websocket")return json({error:"WebSocket required"},426);
 const {socket,response}=Deno.upgradeWebSocket(req);
 let channel:any=null,client:any=null,authenticated=false,initializing=false,closed=false,busy=false,checking=false,lastValid=0,lastMessage=Date.now();
 let identity:any=null,pending=new Map<string,any>(),scenes:any[]=[];
 const cleanup=()=>{if(closed)return;closed=true;clearInterval(tick);clearTimeout(deadline);clearTimeout(lifetime);pending.clear();scenes=[];if(channel&&client)void client.removeChannel(channel);try{socket.close();}catch{}};
 const deadline=setTimeout(()=>{if(!authenticated)cleanup();},10000);
 const lifetime=setTimeout(cleanup,110000);
 const status=async()=>{
  const m=identity.membership;
  const {data,error}=await admin.rpc("chido_direct_live_device",{
   p_user:m.user.id,p_member:m.id,p_company:m.company_id,p_branch:m.branch_id||null,p_member_role:m.role,
   p_client:identity.client,p_action:"status",p_request:identity.request,p_scene:null,p_camera:null
  });
  if(error||!data?.active||data.status!=="approved"||data.request_id!==identity.request||data.device_client!==identity.client||Date.now()>=identity.expiresAt)throw Error("Display no longer approved");
  identity.siteClient=data.site_client;lastValid=Date.now();
 };
 const tick=setInterval(async()=>{
  if(closed||!authenticated)return;
  if(Date.now()-lastMessage>15000){cleanup();return;}
  if(Date.now()-lastValid>1000&&!checking){checking=true;void status().catch(cleanup).finally(()=>{checking=false;});}
  if(Date.now()-lastValid>2500||busy||(!pending.size&&!scenes.length))return;
  busy=true;const batch=[...scenes.map(payload=>['scene',payload]),...pending];scenes=[];pending.clear();
  try{for(const [event,payload] of batch){if(closed)break;const result=await channel.send({type:"broadcast",event,payload});if(result!=="ok")throw Error("Relay unavailable");}}
  catch{cleanup();}finally{busy=false;}
 },20);
 socket.onclose=cleanup;socket.onerror=cleanup;
 socket.onmessage=async event=>{
  if(closed||typeof event.data!=="string"||event.data.length>180000){cleanup();return;}
  lastMessage=Date.now();
  try{
   const body=JSON.parse(event.data);
   if(!authenticated){
    if(initializing){cleanup();return;}initializing=true;
    if(!/^[0-9a-f-]{36}$/i.test(body.client||"")||!/^[0-9a-f-]{36}$/i.test(body.request||""))throw Error("Invalid identity");
    const key=await trustedVerifier();
    const lease=await verifiedLease(body,(bytes:Uint8Array,sig:Uint8Array)=>crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,sig,bytes));
    if(!lease)throw Error("Invalid device grant");
    identity={...lease,client:body.client,request:body.request};await status();
    if(closed)return;
    client=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
    channel=client.channel("chido-direct:"+identity.request,{config:{private:true}});
    channel.on("broadcast",{event:"sync"},(message:any)=>{
     const payload=message.payload;if(!authenticated||closed||payload?.liveRequestId!==identity.request||payload.siteClientId!==identity.siteClient||Date.now()-lastValid>2500)return;
     try{socket.send(JSON.stringify({event:"sync",payload}));}catch{cleanup();}
    });
    channel.subscribe((state:string)=>{
     if(closed)return;
     if(state==="SUBSCRIBED"){authenticated=true;clearTimeout(deadline);socket.send(JSON.stringify({ready:true}));}
     else if(["CHANNEL_ERROR","TIMED_OUT","CLOSED"].includes(state))cleanup();
    });
    return;
   }
   if(!["pose","transforms","scene"].includes(body.event)||!body.payload||body.payload.publisherClientId!==identity.client||body.payload.liveRequestId!==identity.request||!Number.isFinite(body.payload.timestamp))throw Error("Invalid packet");
   if(body.event==="scene"){
    // Structural patches are ordered, never coalesced. Pose data can use the newest sample.
    if(scenes.length>=128){cleanup();return;}scenes.push(body.payload);
   }else if(body.event==="transforms"){
    const previous=pending.get("transforms"),items=new Map((previous?.items||[]).map((item:any)=>[item.id,item]));
    for(const item of body.payload.items||[])items.set(item.id,item);
    pending.set("transforms",{...body.payload,items:[...items.values()]});
   }else pending.set(body.event,body.payload);
  }catch{cleanup();}
 };
 return response;
});
