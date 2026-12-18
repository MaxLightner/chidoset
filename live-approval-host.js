import {supabase,publishLiveScene,publishLiveCamera,withLiveTimeout} from './chido-cloud.js';
import {directLiveTopic} from './live-broadcast.js?v=20261218livefix1';
// Publish the virtual scene only, to the account-owned private session.
// No viewer requests, approval records, or password prompts.
export class DirectLiveHost{
 constructor({getStudio,getMember,getSession,ensureSession,onConnection=()=>{}}){
  Object.assign(this,{getStudio,getMember,getSession,ensureSession,onConnection,clientId:crypto.randomUUID(),nextPoll:0,busy:false,sessionId:null,channel:null,connected:false,epoch:0,lastSnapshotAt:0,viewers:new Map(),persistedDemandUntil:0,nextDemandCheck:0});
  setInterval(()=>void this.poll(),1500);
  window.addEventListener('online',()=>{this.nextPoll=0;void this.poll();});
 }
 packet(state){return {...state,publisherClientId:this.clientId};}
 isAllowed(id){return !!id&&this.sessionId===id&&!!this.getStudio()?.interactive&&navigator.onLine!==false&&this.hasDemand();}
 hasDemand(){const now=Date.now();for(const [id,until] of this.viewers)if(until<=now)this.viewers.delete(id);return this.viewers.size>0||this.persistedDemandUntil>now;}
 demand(p){if(!p||typeof p.viewerId!=='string'||p.viewerId.length>64)return;const active=this.hasDemand();this.viewers.set(p.viewerId,Date.now()+12000);if(!active||p.full){this.nextPoll=0;void this.poll();}}
 connect(id){
  if(this.sessionId===id&&this.channel)return;
  this.disconnect();this.sessionId=id;this.lastSnapshotAt=0;this.nextDemandCheck=0;
  const channel=supabase.channel(directLiveTopic(id),{config:{private:true}}).on('broadcast',{event:'watch'},m=>{if(this.channel===channel)this.demand(m.payload);}).on('broadcast',{event:'unwatch'},m=>{if(this.channel===channel)this.viewers.delete(m.payload?.viewerId);});
  this.channel=channel;
  channel.subscribe(status=>{if(this.channel===channel){this.connected=status==='SUBSCRIBED';if(this.connected){this.nextPoll=0;void this.poll();}}});
 }
 disconnect(){const old=this.channel;this.channel=null;this.sessionId=null;this.connected=false;this.viewers.clear();this.persistedDemandUntil=0;this.nextDemandCheck=0;if(old)void supabase.removeChannel(old);}
 send(event,payload){if(this.connected&&this.channel&&this.hasDemand())void this.channel.send({type:'broadcast',event,payload}).catch(()=>{});}
 broadcastPose(state){this.send('pose',state);}
 broadcastTransforms(state){this.send('transforms',state);}
 broadcastScene(state){if(JSON.stringify(state).length<180000)this.send('scene',state);}
 async readDemand(sessionId){
  const now=Date.now();if(now<this.nextDemandCheck)return;
  this.nextDemandCheck=now+2500;
  try{
   const {data,error}=await withLiveTimeout(supabase.from('live_view_demands').select('requested_at').eq('session_id',sessionId).gte('requested_at',new Date(now-12000).toISOString()).order('requested_at',{ascending:false}).limit(1));
   if(error)throw error;
   if(this.sessionId===sessionId)this.persistedDemandUntil=data?.length?Date.parse(data[0].requested_at)+12000:0;
  }catch(error){console.warn('Live dashboard demand read unavailable',error);}
 }
 async poll(){
  const studio=this.getStudio();if(!studio?.interactive){if(this.sessionId)this.end();return;}
  if(this.busy||Date.now()<this.nextPoll)return;
  this.nextPoll=Date.now()+1200;
  if(navigator.onLine===false){this.onConnection('reconnecting');return;}
  this.busy=true;const epoch=this.epoch;
  try{
   const member=this.getMember();if(!member?.user?.id)return;
   const session=await this.ensureSession();
   if(epoch!==this.epoch||this.getStudio()!==studio||!studio.interactive)return;
   if(!session){this.onConnection('reconnecting');return;}
   this.connect(session.id);
   await this.readDemand(session.id);
   if(epoch!==this.epoch||this.sessionId!==session.id||!this.hasDemand())return;
   // Snapshot delivery is driven by the website.
   const now=Date.now();if(now-this.lastSnapshotAt<1200)return;this.lastSnapshotAt=now;const scene=this.packet({...studio.exportLiveState(),timestamp:now}),camera=this.packet(studio.cameraSnapshot());
   this.broadcastScene(scene);this.broadcastPose(camera);this.onConnection('connected');
   await Promise.all([publishLiveScene(session.id,scene),publishLiveCamera(session.id,camera)]);
  }catch(error){console.warn('Direct live snapshot unavailable',error);this.onConnection('reconnecting');this.nextPoll=Date.now()+5000;}
  finally{this.busy=false;}
 }
 end(){++this.epoch;this.disconnect();this.onConnection('idle');this.nextPoll=0;}
}
