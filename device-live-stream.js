import {SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY} from './backend-config.js';
export class DeviceLiveStream{
 constructor(getMember,{onReady=()=>{},onSync=()=>{}}={}){this.getMember=getMember;this.onReady=onReady;this.onSync=onSync;this.socket=null;this.ready=false;this.epoch=0;this.retryAt=0;}
 async connect(client,request){
  if(this.socket||this.connecting||performance.now()<this.retryAt)return;
  this.connecting=true;const epoch=this.epoch,member=this.getMember();
  try{
   const {readRecord,getDevice,ownerKey}=await import('./offline-store.js?v=20261214sync28');
   const record=await readRecord();
   if(epoch!==this.epoch)return;
   if(!member||!record?.grant||record.owner!==ownerKey(member)||record.device!==getDevice())throw Error('Device account unavailable');
   const url=new URL('/functions/v1/chido-live-stream',SUPABASE_URL);url.protocol='wss:';url.searchParams.set('apikey',SUPABASE_PUBLISHABLE_KEY);
   const socket=new WebSocket(url);this.socket=socket;
   const timer=setTimeout(()=>{if(this.socket===socket&&!this.ready)socket.close();},10000);
   socket.onopen=()=>{if(epoch!==this.epoch){socket.close();return;}socket.send(JSON.stringify({client,request,device:record.device,payload:record.grant.payload,signature:record.grant.signature}));};
   socket.onmessage=event=>{if(this.socket!==socket)return;try{const message=JSON.parse(event.data);if(message.ready===true){this.ready=true;clearTimeout(timer);this.onReady();}else if(message.event==='sync'&&this.ready)this.onSync(message.payload);}catch{}};
   socket.onerror=()=>socket.close();
   socket.onclose=()=>{clearTimeout(timer);if(this.socket===socket){this.socket=null;this.ready=false;this.retryAt=performance.now()+1000;}};
  }catch(error){this.retryAt=performance.now()+3000;console.warn('Device stream reconnecting',error);}
  finally{this.connecting=false;}
 }
 send(event,payload){if(!this.ready||this.socket?.readyState!==WebSocket.OPEN)return false;if(this.socket.bufferedAmount>200000)return false;this.socket.send(JSON.stringify({event,payload}));return true;}
 disconnect(){++this.epoch;const socket=this.socket;this.socket=null;this.ready=false;this.retryAt=0;socket?.close();}
}
