import {DeviceLiveStream} from './device-live-stream.js?v=20261220live10';
import {supabase,withLiveTimeout,storedLiveSession,deviceLiveLeaseCommand} from './chido-cloud.js';
import {directAccountTopic,sceneChanges} from './live-broadcast.js?v=20261220live10';
const isAuthError=(value,status=value?.status)=>status===401||value?.code==='42501'||value?.code==='PGRST301'||value?.code==='PGRST303';
const expiredError=cause=>Object.assign(new Error(cause?.message||'Session expired'),{authExpired:true,cause});
let authRefresh=null;
const recoverAuth=()=>authRefresh??=(async()=>{
 const saved=storedLiveSession();
 const refreshed=await supabase.auth.refreshSession(saved?.refresh_token?{refresh_token:saved.refresh_token}:undefined);
 const token=refreshed?.data?.session?.access_token;
 if(!token||refreshed?.error){
  if(refreshed?.error&&(refreshed.error.status===0||refreshed.error.status>=500))throw refreshed.error;
  throw expiredError(refreshed?.error);
 }
 await supabase.realtime?.setAuth?.(token);
})().finally(()=>{authRefresh=null;});
const command=async(client,action,request=null,scene=null,camera=null,retried=false)=>{
 const {data,error,status}=await withLiveTimeout(supabase.rpc('chido_direct_live',{p_role:'device',p_client:client,p_action:action,p_request:request,p_scene:scene,p_camera:camera}));
 if(!error)return data;
 if(!isAuthError(error,status))throw error;
 if(retried)throw expiredError(error);
 await recoverAuth();
 return command(client,action,request,scene,camera,true);
};

export class DirectLiveHost{
 constructor({getStudio,getMember,onRequest=()=>{},onConnection=()=>{}}){
  Object.assign(this,{getStudio,getMember,onRequest,onConnection,clientId:crypto.randomUUID(),nextPoll:0,busy:false,deciding:false,registered:false,sessionId:null,channel:null,connected:false,epoch:0,lastSnapshotAt:0,pending:null,active:false,stopId:null,authExpired:false,leaseMode:false,lastSendWarn:0,lastSceneKey:null,lastDbPublishAt:0,reconnectNeeded:false});
  this.stream=new DeviceLiveStream(getMember,{onReady:()=>this.transportReady(),onSync:payload=>this.requestSnapshot(payload)});
  this.sceneRevision=0;this.lastSceneDocument=null;this.lastMotion=new Map();this.lastSyncAt=0;
  this.card=document.querySelector('#liveApprovalCard');
  this.message=this.card?.querySelector('[role=status]');
  this.start=this.card?.querySelector('[data-approve]');
  this.stop=this.card?.querySelector('[data-stop]');
  if(this.start)this.start.onclick=()=>void this.approve();
  if(this.stop)this.stop.onclick=()=>void this.end();
  const overlay=document.querySelector('#overlay');
  this.placeCard=()=>{if(!this.card||!overlay)return;const parent=overlay.hidden?document.body:overlay;if(this.card.parentNode!==parent)parent.append(this.card);};
  this.placeCard();
  if(overlay)new MutationObserver(this.placeCard).observe(overlay,{attributes:true,attributeFilter:['hidden']});
  supabase.auth?.onAuthStateChange?.((_,session)=>{if(session?.access_token){this.authExpired=false;if(this.leaseMode){this.leaseMode=false;this.reconnectNeeded=true;}this.nextPoll=0;void Promise.resolve(supabase.realtime?.setAuth?.(session.access_token)).catch(error=>console.warn('Realtime auth update unavailable',error));}});
  setInterval(()=>void this.poll(),1500);
  window.addEventListener('online',()=>{this.nextPoll=0;void this.poll();});
 }
 packet(state){return {...state,timestamp:performance.timeOrigin+performance.now(),publisherClientId:this.clientId,liveRequestId:this.sessionId};}
 isAllowed(id){return !!id&&this.active&&this.sessionId===id&&!this.authExpired&&id!==this.stopId&&!!this.getStudio()?.interactive&&navigator.onLine!==false&&this.owner===this.getMember()?.user?.id;}
 render(){
  if(!this.card)return;this.placeCard();
  if(this.authExpired){
   this.card.hidden=false;
   this.start.hidden=true;
   this.stop.hidden=true;
   this.message.textContent='نشست حساب منقضی شده؛ لطفاً دوباره وارد شوید.';
   return;
  }
  this.card.hidden=!this.pending&&!this.active&&!this.superseded;
  this.start.hidden=!this.pending;this.start.disabled=this.deciding;
  this.stop.hidden=!this.active;
  this.message.textContent=this.superseded?'نمایش زنده این دستگاه غیرفعال شد؛ دستگاه جدیدتری با همین حساب وارد شده است.':this.pending?'درخواست نمایش از داشبورد همین حساب دریافت شد.':this.active?(this.getStudio()?.interactive?'نمایش زنده فعال است':'نمایش تأیید شد؛ برای ارسال صحنه وارد محیط چیدمان شو.'):'';
 }
 connect(id){
  if(this.sessionId!==id){this.disconnect();this.sessionId=id;this.resetPackets();}
  // The verified device grant authorizes the same private live channel through the relay.
  if(this.leaseMode){if(this.channel)this.retireChannel();void this.stream.connect(this.clientId,id);return;}
  if(this.channel&&!this.reconnectNeeded)return;
  if(this.channel)this.retireChannel();
  if(this.retiringChannel)return;
  this.reconnectNeeded=false;
  const channel=supabase.channel(directAccountTopic(id),{config:{private:true}});
  this.channel=channel;
  channel.on('broadcast',{event:'sync'},message=>{if(this.channel===channel)this.requestSnapshot(message.payload);});
  channel.subscribe((status,err)=>{
   if(this.channel!==channel)return;
   if(status==='SUBSCRIBED'){this.connected=true;this.reconnectNeeded=false;this.transportReady();return;}
   if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
    console.warn('Direct display channel error',status,err);
    this.connected=false;
    this.reconnectNeeded=true;
   }
  });
 }
 retireChannel(){const old=this.channel;this.channel=null;this.connected=false;
  if(old){this.retiringChannel=Promise.resolve(supabase.removeChannel(old)).catch(error=>console.warn('Display channel cleanup',error)).finally(()=>{this.retiringChannel=null;});}
 }
 disconnect(){this.stream.disconnect();this.retireChannel();this.sessionId=null;this.reconnectNeeded=false;}
 send(event,payload){
  if(!this.isAllowed(this.sessionId))return false;
  if(this.stream.send(event,payload))return true;
  if(!this.connected||!this.channel)return false;
  const channel=this.channel;
  void channel.send({type:'broadcast',event,payload}).then(result=>{if(result!=='ok'&&result!==undefined)throw Error('Broadcast '+result);}).catch(error=>{
   if(this.channel!==channel)return;
   const now=performance.now();
   if(now-this.lastSendWarn>5000){this.lastSendWarn=now;console.warn('Direct display broadcast error',event,error);}
   this.connected=false;
   this.reconnectNeeded=true;
  });
  return true;
 }
 resetPackets(){this.sceneRevision=0;this.lastSceneDocument=null;this.lastMotion.clear();this.lastSyncAt=0;this.sceneSendQueue=null;this.needsSnapshot=false;}
 transportReady(){this.lastSceneDocument=null;this.lastMotion.clear();this.sceneSendQueue=null;this.needsSnapshot=false;this.publishCurrentScene(true);this.onConnection('connected');}
 requestSnapshot(payload){if(payload?.liveRequestId!==this.sessionId||payload?.siteClientId!==this.siteClient||!this.isAllowed(this.sessionId))return;
  const now=performance.now();if(now-this.lastSyncAt<250&&this.lastSyncAt)return;this.lastSyncAt=now;this.publishCurrentScene(true);
 }
 publishCurrentScene(force=false){if(!this.isAllowed(this.sessionId))return false;const studio=this.getStudio();return this.broadcastScene(this.packet(studio.exportLiveState()),force);}
 broadcastPose(state){const sent=this.send('pose',state);if(this.sceneSendQueue)this.drainScene();else if(this.needsSnapshot){this.needsSnapshot=false;this.publishCurrentScene(true);}return sent;}
 broadcastTransforms(state){
  const items=state.items||[],changed=[],keys=new Set();for(const item of items){keys.add(item.id);const key=JSON.stringify([item.index,item.position,item.rotation,item.hidden]);if(this.lastMotion.get(item.id)!==key)changed.push([item,key]);}
  for(const id of this.lastMotion.keys())if(!keys.has(id))this.lastMotion.delete(id);
  if(!changed.length)return true;
  if(!this.send('transforms',{...state,items:changed.map(([item])=>item)}))return false;
  for(const [item,key] of changed)this.lastMotion.set(item.id,key);return true;
 }
 broadcastScene(state,force=false){
  if(!state||!this.isAllowed(this.sessionId))return false;
  if(this.sceneSendQueue){if(force)this.needsSnapshot=true;this.drainScene();return false;}
  const previous=this.lastSceneDocument,changes=previous?sceneChanges(previous,state):null;
  if(previous&&!force&&!Object.keys(changes).length)return true;
  const sceneRevision=this.sceneRevision+1;
  const payload=force||!previous?{...state,sceneRevision}:{timestamp:state.timestamp,publisherClientId:state.publisherClientId,liveRequestId:state.liveRequestId,baseRevision:this.sceneRevision,sceneRevision,changes};
  const json=JSON.stringify(payload);
  if(json.length<=40000){if(!this.send('scene',payload))return false;this.sceneRevision=sceneRevision;this.lastSceneDocument=state;return true;}
  // Split large rooms into bounded Realtime messages, without writing a snapshot to the database.
  const partCount=Math.ceil(json.length/40000),parts=[];
  for(let partIndex=0;partIndex<partCount;partIndex++)parts.push({timestamp:state.timestamp,publisherClientId:state.publisherClientId,liveRequestId:state.liveRequestId,sceneRevision,partIndex,partCount,chunk:json.slice(partIndex*40000,(partIndex+1)*40000)});
  this.sceneSendQueue={parts,offset:0,sceneRevision,state};return this.drainScene();
 }
 drainScene(){
  const queue=this.sceneSendQueue;if(!queue)return true;
  if(!this.send('scene',queue.parts[queue.offset]))return false;
  if(++queue.offset<queue.parts.length)return false;
  this.sceneRevision=queue.sceneRevision;this.lastSceneDocument=queue.state;this.sceneSendQueue=null;return true;}
 apply(row){
  this.siteClient=row.site_client||null;
  this.superseded=!row.active;
  this.pending=row.active&&row.status==='requested'&&row.request_id!==this.stopId?row.request_id:null;
  this.active=!!(row.active&&row.status==='approved'&&row.request_id&&row.request_id!==this.stopId);
  if(this.active){this.connect(row.request_id);this.onRequest(row.request_id);}
  else{this.disconnect();this.onRequest(null);}
  this.render();
 }
 async command(client,action,request=null,scene=null,camera=null){
  const member=this.getMember();
  if(!this.leaseMode&&storedLiveSession()?.access_token){
   try{const row=await command(client,action,request,scene,camera);this.authExpired=false;return row;}
   catch(error){if(!error?.authExpired&&!isAuthError(error))throw error;}
  }
  const row=await deviceLiveLeaseCommand(member,client,action,request,scene,camera);
  if(this.owner===member?.user?.id&&this.clientId===client){
   this.leaseMode=true;this.authExpired=false;
   if(this.channel)this.retireChannel();
  }
  return row;
 }
 async approve(){
  if(this.deciding||!this.pending||!this.registered||this.owner!==this.getMember()?.user?.id)return;
  const request=this.pending,client=this.clientId,epoch=this.epoch;
  this.deciding=true;this.render();
  try{
   const result=await this.command(client,'approve',request);
   if(epoch===this.epoch&&this.owner===this.getMember()?.user?.id)this.apply(result);
  }catch(error){
   console.warn('Live approval failed',error);
   if(error?.authExpired||isAuthError(error)){this.authExpired=true;this.render();}
   else if(this.message)this.message.textContent='تأیید ثبت نشد؛ دوباره شروع نمایش را بزن.';
  }
  finally{this.deciding=false;this.nextPoll=0;void this.poll();}
 }
 async poll(){
  if(this.busy||this.deciding||performance.now()<this.nextPoll)return;
  const owner=this.getMember()?.user?.id;
  if(!owner){if(this.owner)this.reset();this.leavingOwner=null;return;}
  if(this.leavingOwner===owner)return;
  if(this.owner!==owner){this.reset();this.owner=owner;}
  // A missing token must not permanently block a newly available device grant.
  this.nextPoll=performance.now()+1200;
  if(navigator.onLine===false){if(this.active)this.onConnection('reconnecting');return;}
  this.busy=true;const epoch=this.epoch,client=this.clientId;
  try{
   const row=await this.command(client,this.registered?'status':'register');
   if(epoch!==this.epoch||this.getMember()?.user?.id!==owner)return;
   this.registered=true;this.apply(row);
   // Explicit stop retries independently; a failed stop cannot block reading a fresh request.
   if(this.stopId){
    if(row.request_id!==this.stopId||row.status==='ended'||!row.active)this.stopId=null;
    else void this.flushStop(client,this.stopId);
   }
   const studio=this.getStudio();
   if(!this.isAllowed(this.sessionId)){this.onConnection('idle');return;}
   // Only account/approval status is polled. No pose or scene is persisted in the database.
   if(this.connected||this.stream.ready){this.publishCurrentScene();this.onConnection('connected');}
   else this.onConnection('reconnecting');
  }catch(error){
   if(error?.authExpired||isAuthError(error)){
    this.authExpired=true;this.nextPoll=performance.now()+10000;
    this.retireChannel();
    this.reconnectNeeded=true;
    this.onConnection('idle');
    this.render();
    return;
   }
   console.warn('Direct display unavailable',error);
   if(this.active)this.onConnection('reconnecting');
  }
  finally{this.busy=false;}
 }
 async flushStop(client,id){
  if(this.stopping)return;this.stopping=true;
  try{await this.command(client,'stop',id);if(this.clientId===client&&this.stopId===id)this.stopId=null;}
  catch(error){console.warn('Display stop will retry',error);}
  finally{this.stopping=false;this.nextPoll=0;}
 }
 async end(){const id=this.pending||this.sessionId;if(!id)return;this.stopId=id;this.pending=null;this.active=false;this.disconnect();this.onRequest(null);this.render();if(navigator.onLine!==false)await this.flushStop(this.clientId,id);}
 reset(){++this.epoch;this.registered=false;this.owner=null;this.pending=null;this.active=false;this.superseded=false;this.stopId=null;this.authExpired=false;this.leaseMode=false;this.reconnectNeeded=false;this.lastSceneKey=null;this.lastDbPublishAt=0;this.clientId=crypto.randomUUID();this.disconnect();this.onRequest(null);this.render();this.nextPoll=0;}
 async leave(){const client=this.clientId,registered=this.registered;this.leavingOwner=this.owner;this.reset();if(registered&&navigator.onLine!==false)try{await this.command(client,'leave');}catch(error){console.warn('Display leave unavailable',error);}}
}
