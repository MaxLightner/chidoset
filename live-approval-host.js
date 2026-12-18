import {supabase,publishLiveScene,publishLiveCamera,withLiveTimeout} from './chido-cloud.js';
import {directLiveTopic} from './live-broadcast.js?v=20261218approval2';
// The tablet cannot publish until it atomically claims a persisted viewer request.
export class DirectLiveHost{
 constructor({getStudio,getMember,getSession,ensureSession,onConnection=()=>{}}){
  Object.assign(this,{getStudio,getMember,getSession,ensureSession,onConnection,clientId:crypto.randomUUID(),nextPoll:0,busy:false,deciding:false,sessionId:null,channel:null,connected:false,epoch:0,lastSnapshotAt:0,approved:new Set(),pending:null,ending:new Set()});
  this.card=document.querySelector('#liveApprovalCard');
  this.message=this.card?.querySelector('[role=status]');
  this.start=this.card?.querySelector('[data-approve]');
  this.stop=this.card?.querySelector('[data-stop]');
  if(this.start)this.start.onclick=()=>void this.approve();
  if(this.stop)this.stop.onclick=()=>this.end();
  setInterval(()=>void this.poll(),1500);
  window.addEventListener('online',()=>{this.nextPoll=0;if(this.owner===this.getMember()?.user?.id)void this.flushEnded().catch(()=>{});void this.poll();});
 }
 packet(state){return {...state,publisherClientId:this.clientId};}
 isAllowed(id){return !!id&&this.sessionId===id&&!!this.getStudio()?.interactive&&navigator.onLine!==false&&this.approved.size>0&&this.owner===this.getMember()?.user?.id;}
 render(){
  if(!this.card)return;
  const active=this.approved.size>0;
  this.card.hidden=!this.pending&&!active;
  this.start.hidden=!this.pending;this.start.disabled=this.deciding;
  this.stop.hidden=!active;
  this.message.textContent=this.pending?(this.pending.requester_id===this.owner?'درخواست نمایش از داشبورد همین حساب دریافت شد.':'درخواست نمایش از لینک مهمان دریافت شد.'):(active?'نمایش زنده فعال است':'');
 }
 connect(id){
  if(this.sessionId===id&&this.channel)return;
  this.disconnect();this.sessionId=id;this.lastSnapshotAt=0;
  const channel=supabase.channel(directLiveTopic(id),{config:{private:true}});
  this.channel=channel;channel.subscribe(status=>{if(this.channel===channel){this.connected=status==='SUBSCRIBED';if(this.connected){this.nextPoll=0;void this.poll();}}});
 }
 disconnect(){const old=this.channel;this.channel=null;this.sessionId=null;this.connected=false;this.approved.clear();this.pending=null;this.render();if(old)void supabase.removeChannel(old);}
 send(event,payload){if(this.connected&&this.channel&&this.isAllowed(this.sessionId))void this.channel.send({type:'broadcast',event,payload}).catch(()=>{});}
 broadcastPose(state){this.send('pose',state);}
 broadcastTransforms(state){this.send('transforms',state);}
 broadcastScene(state){if(JSON.stringify(state).length<180000)this.send('scene',state);}
 async readRequests(id){
  const {data,error}=await withLiveTimeout(supabase.from('live_view_requests').select('id,requester_id,status,host_client_id,created_at').eq('session_id',id).in('status',['requested','approved']).order('created_at',{ascending:true}).order('id',{ascending:true}));
  if(error)throw error;
  return data||[];
 }
 async approve(){
  if(this.deciding||!this.pending||!this.sessionId||!this.getStudio()?.interactive||this.owner!==this.getMember()?.user?.id)return;
  const request=this.pending,id=this.sessionId,epoch=this.epoch;this.deciding=true;this.render();
  try{
   const {data,error}=await withLiveTimeout(supabase.from('live_view_requests').update({status:'approved',host_client_id:this.clientId}).eq('id',request.id).eq('session_id',id).eq('status','requested').is('host_client_id',null).select('id').maybeSingle());
   if(error)throw error;
   if(epoch!==this.epoch||this.sessionId!==id||!this.getStudio()?.interactive){if(data)this.ending.add(data.id);return;}
   if(data){this.approved.add(data.id);this.lastSnapshotAt=0;}
   this.pending=null;this.nextPoll=0;
  }catch(error){console.warn('Live approval failed',error);if(this.message)this.message.textContent='تأیید ثبت نشد؛ دوباره شروع نمایش را بزن.';}
  finally{this.deciding=false;if(this.start)this.start.disabled=false;void this.poll();}
 }
 async flushEnded(){
  if(!this.ending.size)return;
  const ids=[...this.ending];
  const {error}=await withLiveTimeout(supabase.from('live_view_requests').update({status:'ended'}).in('id',ids).eq('host_client_id',this.clientId).eq('status','approved'));
  if(error)throw error;
  for(const id of ids)this.ending.delete(id);
 }
 async poll(){
  if(this.busy||this.deciding||Date.now()<this.nextPoll)return;
  const studio=this.getStudio(),member=this.getMember(),owner=member?.user?.id;
  if(!studio?.interactive||!owner){if(this.sessionId)this.end();return;}
  if(this.owner&&this.owner!==owner){this.end();this.ending.clear();}
  this.owner=owner;this.nextPoll=Date.now()+1200;
  if(navigator.onLine===false){if(this.approved.size)this.onConnection('reconnecting');return;}
  this.busy=true;const epoch=this.epoch;
  try{
   await this.flushEnded();
   const session=await this.ensureSession();
   if(epoch!==this.epoch||this.getStudio()!==studio||!studio.interactive||this.getMember()?.user?.id!==owner)return;
   if(!session)return;
   this.connect(session.id);
   const rows=await this.readRequests(session.id);
   if(epoch!==this.epoch||this.sessionId!==session.id||this.getMember()?.user?.id!==owner)return;
   // Server order decides the newest approval, never the tablet's wall clock.
   const approvals=rows.filter(r=>r.status==='approved'&&r.host_client_id);
   const latest=approvals.at(-1);
   this.approved=new Set(latest?.host_client_id===this.clientId?approvals.filter(r=>r.host_client_id===this.clientId&&!this.ending.has(r.id)).map(r=>r.id):[]);
   // A request is independent of previous tablet IDs. Always show the newest pending request.
   this.pending=rows.filter(r=>r.status==='requested'&&!r.host_client_id).at(-1)||null;
   this.render();
   if(this.approved.size){
    // Close only the older approvals observed in this read; never close a concurrently created approval.
    const superseded=approvals.filter(r=>r.host_client_id!==this.clientId).map(r=>r.id);
    if(superseded.length){
     try{
      const {error}=await withLiveTimeout(supabase.from('live_view_requests').update({status:'ended'}).eq('session_id',session.id).in('id',superseded).eq('status','approved'));
      if(error)throw error;
     }catch(error){console.warn('Superseded live approval cleanup will retry',error);}
    }
   }
   if(epoch!==this.epoch||this.sessionId!==session.id||this.getMember()?.user?.id!==owner)return;
   if(!this.isAllowed(session.id)){this.onConnection('idle');return;}
   const now=Date.now();if(now-this.lastSnapshotAt<1200)return;this.lastSnapshotAt=now;
   const scene=this.packet({...studio.exportLiveState(),timestamp:now}),camera=this.packet(studio.cameraSnapshot());
   this.broadcastScene(scene);this.broadcastPose(camera);
   await Promise.all([publishLiveScene(session.id,scene),publishLiveCamera(session.id,camera)]);
   this.onConnection('connected');
  }catch(error){console.warn('Live approval/snapshot unavailable',error);if(this.approved.size)this.onConnection('reconnecting');this.nextPoll=Date.now()+3000;}
  finally{this.busy=false;}
 }
 end(){++this.epoch;for(const id of this.approved)this.ending.add(id);this.disconnect();this.onConnection('idle');this.nextPoll=0;if(navigator.onLine!==false)void this.flushEnded().catch(()=>{});}
}
