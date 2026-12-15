import {supabase,publishLiveScene,publishLiveCamera} from './chido-cloud.js';
import {directLiveTopic} from './live-broadcast.js?v=20261215direct36';
// Publish the virtual scene only, to the account-owned private session.
// No viewer requests, approval records, or password prompts.
export class DirectLiveHost{
 constructor({getStudio,getMember,getSession,ensureSession,onConnection=()=>{}}){
  Object.assign(this,{getStudio,getMember,getSession,ensureSession,onConnection,clientId:crypto.randomUUID(),nextPoll:0,busy:false,sessionId:null,channel:null,connected:false,epoch:0,lastSnapshotAt:0});
  setInterval(()=>void this.poll(),1500);
  window.addEventListener('online',()=>{this.nextPoll=0;void this.poll();});
 }
 packet(state){return {...state,publisherClientId:this.clientId};}
 isAllowed(id){return !!id&&this.sessionId===id&&!!this.getStudio()?.interactive&&navigator.onLine!==false;}
 connect(id){
  if(this.sessionId===id&&this.channel)return;
  this.disconnect();this.sessionId=id;this.lastSnapshotAt=0;
  const channel=supabase.channel(directLiveTopic(id),{config:{private:true}});
  this.channel=channel;
  channel.subscribe(status=>{if(this.channel===channel){this.connected=status==='SUBSCRIBED';if(this.connected){this.nextPoll=0;void this.poll();}}});
 }
 disconnect(){const old=this.channel;this.channel=null;this.sessionId=null;this.connected=false;if(old)void supabase.removeChannel(old);}
 send(event,payload){if(this.connected&&this.channel)void this.channel.send({type:'broadcast',event,payload}).catch(()=>{});}
 broadcastPose(state){this.send('pose',state);}
 broadcastTransforms(state){this.send('transforms',state);}
 broadcastScene(state){if(JSON.stringify(state).length<180000)this.send('scene',state);}
 async poll(){
  const studio=this.getStudio();if(!studio?.interactive){if(this.sessionId)this.end();return;}
  if(this.busy||Date.now()<this.nextPoll)return;
  this.nextPoll=Date.now()+1200;
  if(navigator.onLine===false){this.onConnection('reconnecting');return;}
  this.busy=true;const epoch=this.epoch;
  try{
   const member=this.getMember();if(!member?.user?.id)return;
   const {data,error}=await supabase.auth.getSession();
   if(error||data.session?.user?.id!==member.user.id){this.disconnect();this.onConnection('reconnecting');this.nextPoll=Date.now()+15000;return;}
   const session=await this.ensureSession();
   if(epoch!==this.epoch||this.getStudio()!==studio||!studio.interactive)return;
   if(!session){this.onConnection('reconnecting');return;}
   this.connect(session.id);
   // Always keep authenticated snapshots fresh for new viewers and fallback.
   const now=Date.now();const scene=this.packet({...studio.exportLiveState(),timestamp:now}),camera=this.packet(studio.cameraSnapshot());
   await Promise.all([publishLiveScene(session.id,scene),publishLiveCamera(session.id,camera)]);
   if(epoch!==this.epoch)return;
   this.broadcastScene(scene);this.broadcastPose(camera);this.onConnection('connected');
  }catch(error){console.warn('Direct live snapshot unavailable',error);this.onConnection('reconnecting');this.nextPoll=Date.now()+5000;}
  finally{this.busy=false;}
 }
 end(){++this.epoch;this.disconnect();this.onConnection('idle');this.nextPoll=0;}
}
