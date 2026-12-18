import {supabase,withLiveTimeout} from './chido-cloud.js';
import {directAccountTopic} from './live-broadcast.js?v=20261218direct3';
const command=(client,action,request=null,scene=null,camera=null)=>withLiveTimeout(supabase.rpc('chido_direct_live',{p_role:'device',p_client:client,p_action:action,p_request:request,p_scene:scene,p_camera:camera})).then(({data,error})=>{if(error)throw error;return data;});

export class DirectLiveHost{
 constructor({getStudio,getMember,onRequest=()=>{},onConnection=()=>{}}){
  Object.assign(this,{getStudio,getMember,onRequest,onConnection,clientId:crypto.randomUUID(),nextPoll:0,busy:false,deciding:false,registered:false,sessionId:null,channel:null,connected:false,epoch:0,lastSnapshotAt:0,pending:null,active:false,stopId:null});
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
  setInterval(()=>void this.poll(),1500);
  window.addEventListener('online',()=>{this.nextPoll=0;void this.poll();});
 }
 packet(state){return {...state,timestamp:performance.timeOrigin+performance.now(),publisherClientId:this.clientId,liveRequestId:this.sessionId};}
 isAllowed(id){return !!id&&this.active&&this.sessionId===id&&id!==this.stopId&&!!this.getStudio()?.interactive&&navigator.onLine!==false&&this.owner===this.getMember()?.user?.id;}
 render(){
  if(!this.card)return;this.placeCard();
  this.card.hidden=!this.pending&&!this.active&&!this.superseded;
  this.start.hidden=!this.pending;this.start.disabled=this.deciding;
  this.stop.hidden=!this.active;
  this.message.textContent=this.superseded?'نمایش زنده این دستگاه غیرفعال شد؛ دستگاه جدیدتری با همین حساب وارد شده است.':this.pending?'درخواست نمایش از داشبورد همین حساب دریافت شد.':this.active?(this.getStudio()?.interactive?'نمایش زنده فعال است':'نمایش تأیید شد؛ برای ارسال صحنه وارد محیط چیدمان شو.'):'';
 }
 connect(id){
  if(this.sessionId===id&&this.channel)return;
  this.disconnect();this.sessionId=id;this.lastSnapshotAt=0;
  const channel=supabase.channel(directAccountTopic(id),{config:{private:true}});
  this.channel=channel;channel.subscribe(status=>{if(this.channel===channel)this.connected=status==='SUBSCRIBED';});
 }
 disconnect(){const old=this.channel;this.channel=null;this.sessionId=null;this.connected=false;if(old)void supabase.removeChannel(old);}
 send(event,payload){if(this.connected&&this.channel&&this.isAllowed(this.sessionId))void this.channel.send({type:'broadcast',event,payload}).catch(()=>{});}
 broadcastPose(state){this.send('pose',state);}
 broadcastTransforms(state){this.send('transforms',state);}
 broadcastScene(state){if(JSON.stringify(state).length<180000)this.send('scene',state);}
 apply(row){
  this.superseded=!row.active;
  this.pending=row.active&&row.status==='requested'&&row.request_id!==this.stopId?row.request_id:null;
  this.active=!!(row.active&&row.status==='approved'&&row.request_id&&row.request_id!==this.stopId);
  if(this.active){this.connect(row.request_id);this.onRequest(row.request_id);}
  else{this.disconnect();this.onRequest(null);}
  this.render();
 }
 async approve(){
  if(this.deciding||!this.pending||!this.registered||this.owner!==this.getMember()?.user?.id)return;
  const request=this.pending,client=this.clientId,epoch=this.epoch;
  this.deciding=true;this.render();
  try{
   const result=await command(client,'approve',request);
   if(epoch===this.epoch&&this.owner===this.getMember()?.user?.id)this.apply(result);
  }catch(error){console.warn('Live approval failed',error);if(this.message)this.message.textContent='تأیید ثبت نشد؛ دوباره شروع نمایش را بزن.';}
  finally{this.deciding=false;this.nextPoll=0;void this.poll();}
 }
 async poll(){
  if(this.busy||this.deciding||performance.now()<this.nextPoll)return;
  const owner=this.getMember()?.user?.id;
  if(!owner){if(this.owner)this.reset();this.leavingOwner=null;return;}
  if(this.leavingOwner===owner)return;
  if(this.owner!==owner){this.reset();this.owner=owner;}
  this.nextPoll=performance.now()+1200;
  if(navigator.onLine===false){if(this.active)this.onConnection('reconnecting');return;}
  this.busy=true;const epoch=this.epoch,client=this.clientId;
  try{
   const row=await command(client,this.registered?'status':'register');
   if(epoch!==this.epoch||this.getMember()?.user?.id!==owner)return;
   this.registered=true;this.apply(row);
   // Explicit stop retries independently; a failed stop cannot block reading a fresh request.
   if(this.stopId){
    if(row.request_id!==this.stopId||row.status==='ended'||!row.active)this.stopId=null;
    else void this.flushStop(client,this.stopId);
   }
   const studio=this.getStudio();
   if(!this.isAllowed(this.sessionId)){this.onConnection('idle');return;}
   const id=this.sessionId,now=performance.now();
   if(now-this.lastSnapshotAt<1200&&this.lastSnapshotAt)return;
   this.lastSnapshotAt=now;
   const scene=this.packet(studio.exportLiveState()),camera=this.packet(studio.cameraSnapshot());
   this.broadcastScene(scene);this.broadcastPose(camera);
   const result=await command(client,'publish',id,scene,camera);
   if(epoch===this.epoch&&this.owner===this.getMember()?.user?.id&&id===this.sessionId){this.apply(result);this.onConnection('connected');}
  }catch(error){console.warn('Direct display unavailable',error);if(this.active)this.onConnection('reconnecting');}
  finally{this.busy=false;}
 }
 async flushStop(client,id){
  if(this.stopping)return;this.stopping=true;
  try{await command(client,'stop',id);if(this.clientId===client&&this.stopId===id)this.stopId=null;}
  catch(error){console.warn('Display stop will retry',error);}
  finally{this.stopping=false;this.nextPoll=0;}
 }
 async end(){const id=this.pending||this.sessionId;if(!id)return;this.stopId=id;this.pending=null;this.active=false;this.disconnect();this.onRequest(null);this.render();if(navigator.onLine!==false)await this.flushStop(this.clientId,id);}
 reset(){++this.epoch;this.registered=false;this.owner=null;this.pending=null;this.active=false;this.superseded=false;this.stopId=null;this.clientId=crypto.randomUUID();this.disconnect();this.onRequest(null);this.render();this.nextPoll=0;}
 async leave(){const client=this.clientId,registered=this.registered;this.leavingOwner=this.owner;this.reset();if(registered&&navigator.onLine!==false)try{await command(client,'leave');}catch(error){console.warn('Display leave unavailable',error);}}
}
