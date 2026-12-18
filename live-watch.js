import {supabase,withLiveTimeout} from './chido-cloud.js?v=20261218livefix1';
import {recordRuntime,recordRuntimeError} from './runtime-health.js?v=0.16.1';
import * as THREE from './vendor/three.module.js';
import {LiveViewCamera} from './live-view-camera.js?v=20261211showroom2';
import {directLiveTopic} from './live-broadcast.js?v=20261218livefix1';
export class DirectLiveWatch{
 constructor(studio,{onState=()=>{},onCamera=()=>{}}={}){
  Object.assign(this,{studio,onState,onCamera,clientId:crypto.randomUUID(),sessionId:null,userId:null,request:null,channel:null,fastChannel:null,fastTopic:null,busy:false,starting:false,epoch:0,lastKey:null,camera:null,wanted:false});
  studio.scene.background?.set('#ffffff');studio.renderer.setClearColor('#ffffff',1);studio.setPhotoMode(true);
  this.viewerCamera=new LiveViewCamera(studio);
  this.grid=new THREE.GridHelper(10,20,0xdce4df,0xeaf0ec);studio.scene.add(this.grid);
  this.timer=setInterval(()=>{this.requestData();this.progress();void this.refresh();},2200);this.onlineHandler=()=>{this.requestData(true);void this.refresh();};window.addEventListener('online',this.onlineHandler);
  this.emit('idle','محیط سه‌بعدی آماده است','برای نمایش، «نمایش همین‌جا» را بزن.');
 }
 emit(phase,label,message='',extra={}){const state={phase,label,message,...extra},key=JSON.stringify(state);if(key!==this.lastState){this.lastState=key;if(this.grid)this.grid.visible=!this.camera;this.onState(state);}}
 standby(){this.studio.externalCameraState=null;this.viewerCamera.reset();const camera=this.studio.camera;camera.position.set(5.2,4.4,6);camera.lookAt(.6,0,-.5);this.viewerCamera.setFov(this.viewerCamera.fov);this.studio.resize();}
 setLensFov(degrees){return this.viewerCamera.setFov(degrees);}
 async requestData(full=false){
  if(!this.wanted||!this.sessionId||!this.userId||navigator.onLine===false)return;
  if(this.fastChannel&&this.subscribed)void this.fastChannel.send({type:'broadcast',event:'watch',payload:{viewerId:this.clientId,full}}).catch(()=>{});
  // Persist viewer demand even when the WebSocket cannot connect.
  const now=Date.now();if(this.demandBusy||(!full&&now<(this.nextDemandWrite||0)))return;
  this.demandBusy=true;this.nextDemandWrite=now+3500;
  try{const {error}=await withLiveTimeout(supabase.from('live_view_demands').upsert({session_id:this.sessionId,viewer_id:this.userId,requested_at:new Date(now).toISOString()},{onConflict:'session_id,viewer_id'}));if(error)throw error;}
  catch(error){recordRuntimeError('direct-watch-demand',error);}
  finally{this.demandBusy=false;}
 }
 async start(sessionId,userId){
  if(this.wanted&&this.sessionId===sessionId){void this.refresh();return;}
  const keep=this.wanted&&!!this.lastKey;this.stop(keep);this.wanted=true;this.sessionId=sessionId;this.userId=userId;this.nextDemandWrite=0;
  this.lastSceneTimestamp=0;this.lastTransformTimestamp=0;this.lastLivePoseAt=0;this.publisher=null;
  const epoch=this.epoch;
  this.emit(keep?'stale':'loading','در حال اتصال به نمایش زنده','در حال دریافت صحنه اپلیکیشن…');
  this.fastChannel=supabase.channel(directLiveTopic(sessionId),{config:{private:true}})
   .on('broadcast',{event:'pose'},m=>{if(this.epoch===epoch)this.applyCamera(m.payload);})
   .on('broadcast',{event:'transforms'},m=>{if(this.epoch===epoch)this.applyTransforms(m.payload);})
   .on('broadcast',{event:'scene'},m=>{if(this.epoch===epoch)this.applyScene(m.payload);})
   .subscribe(status=>{if(this.epoch!==epoch)return;this.subscribed=status==='SUBSCRIBED';if(this.subscribed){this.requestData(true);void this.refresh();}else if(this.lastKey)this.emit('stale','در انتظار اینترنت؛ آخرین صحنه حفظ شد');});
  void this.requestData(true);await this.refresh();
 }
 async refresh(){
  if(!this.wanted||!this.sessionId||this.busy)return;
  this.busy=true;const epoch=this.epoch,sessionId=this.sessionId;
  try{
   const [scene,camera]=await Promise.all([
    withLiveTimeout(supabase.from('live_session_scenes').select('scene_state,updated_at').eq('session_id',sessionId).single()),
    withLiveTimeout(supabase.from('live_session_cameras').select('camera_state,updated_at').eq('session_id',sessionId).single())
   ]);
   if(epoch!==this.epoch)return;
   if(scene.error)throw scene.error;if(camera.error)throw camera.error;
   this.applyScene(scene.data.scene_state);const age=Date.now()-Date.parse(camera.data.updated_at);this.applyCamera(camera.data.camera_state,Number.isFinite(age)&&age<8000);this.progress();
  }catch(error){if(epoch===this.epoch){recordRuntimeError('direct-watch-read',error);this.emit(this.lastKey?'stale':'error','در انتظار اتصال؛ آخرین صحنه حفظ شد','همگام‌سازی خودکار ادامه پیدا می‌کند.');}}
  finally{this.busy=false;}
 }
 acceptPublisher(state){
  if(!this.wanted||!state||state.waiting||!Number.isFinite(Number(state.timestamp))||Number(state.timestamp)<=0)return false;
  const publisher=state.publisherClientId||'legacy:'+this.sessionId;
  if(this.publisher&&this.publisher!==publisher){
   if(Number(state.timestamp)<=Math.max(this.lastSceneTimestamp||0,Number(this.camera?.timestamp||0)))return false;
   this.lastSceneTimestamp=0;this.lastTransformTimestamp=0;this.lastTransforms=null;this.lastKey=null;this.camera=null;this.viewerCamera.reset();
  }
  this.publisher=publisher;return true;
 }
 applyScene(state){
  if(!this.acceptPublisher(state))return;
  if(Number(state.timestamp||0)<this.lastSceneTimestamp)return;
  // Floor tracking can move continuously; it must not destroy/reload the same models.
  const key=JSON.stringify({items:state.items,cloudProducts:state.cloudProducts,liveMaterials:state.liveMaterials,architecture:state.architecture,whiteFloor:state.whiteFloor});
  if(key===this.lastKey){
   this.lastSceneTimestamp=Math.max(this.lastSceneTimestamp||0,Number(state.timestamp||0));
   if(state.spatial){this.studio.model.restore(state.spatial);this.studio.syncSpatial();}
   if(Number(state.timestamp||0)>=Number(this.camera?.timestamp||0)&&Array.isArray(state.floorPose)&&state.floorPose.length===16&&state.floorPose.every(Number.isFinite)){const frame=this.studio.floorFrame;frame.matrix.fromArray(state.floorPose).decompose(frame.position,frame.quaternion,frame.scale);frame.updateMatrixWorld(true);}
   this.studio.root.visible=true;
   return;
  }
  this.lastSceneTimestamp=Number(state.timestamp||0);this.lastKey=key;const revision=(this.sceneRevision||0)+1;this.sceneRevision=revision;
  this.studio.syncLiveState(Number(state.timestamp||0)<Number(this.camera?.timestamp||0)?{...state,floorPose:this.camera.floorPose}:state);this.studio.setPhotoMode(true);this.studio.scene.background?.set('#ffffff');this.loadStarted=Date.now();
  if(this.lastTransforms&&Number(this.lastTransforms.timestamp)>=Number(state.timestamp||0))this.applyTransforms(this.lastTransforms,true);
  void Promise.allSettled(this.studio.items.map(item=>item.userData.loadPromise).filter(Boolean)).then(()=>{if(this.sceneRevision===revision&&this.wanted)this.progress();});
  this.progress();
 }
 applyCamera(state,live=true){
  if(!this.acceptPublisher(state))return;
  if(this.camera&&Number(state.timestamp)<Number(this.camera.timestamp))return;
  if(!this.viewerCamera.setPose(state))return;
  this.camera=state;if(live)this.lastLivePoseAt=Date.now();this.onCamera(state);this.progress();
 }
 applyTransforms(state,replay=false){
  if(!this.acceptPublisher(state)||!Array.isArray(state.items))return;
  if(!replay&&Number(state.timestamp||0)<(this.lastSceneTimestamp||0))return;
  if(!replay&&Number(state.timestamp||0)<this.lastTransformTimestamp)return;
  if(!replay){this.lastTransformTimestamp=Number(state.timestamp||0);this.lastTransforms=state;}
  const byId=new Map(this.studio.items.map(item=>[item.userData.id,item]));
  for(const item of state.items){
   const mesh=byId.get(item.id);
   if(!mesh||mesh.userData.index!==item.index||!Array.isArray(item.position)||item.position.length!==3||!item.position.every(Number.isFinite))continue;
   mesh.position.fromArray(item.position);
   if(Number.isFinite(item.rotation))mesh.rotation.y=item.rotation;
   if(typeof item.hidden==='boolean'){mesh.userData.hidden=item.hidden;mesh.visible=!item.hidden;}
  }
 }
 progress(){
  if(!this.wanted)return;
  const items=this.studio.items.filter(item=>item.userData.imported),failed=items.filter(item=>item.userData.loadError),loaded=items.filter(item=>item.userData.modelLoaded).length,total=items.length;
  if(failed.length){this.emit('model-error','بعضی مدل‌ها بارگذاری نشدند','با «تلاش دوباره» دریافت مدل‌ها را تکرار کن.',{loaded,total});return;}
  if(loaded<total){this.emit('loading','در حال بارگذاری مدل‌ها',loaded+' از '+total+' مدل آماده است.',{loaded,total});return;}
  if(!this.camera||!this.lastLivePoseAt||Date.now()-this.lastLivePoseAt>8000){this.emit(this.lastKey?'stale':'camera',this.lastKey?'در انتظار اینترنت؛ آخرین صحنه حفظ شد':'منتظر نمای تازهٔ اپلیکیشن هستیم','همگام‌سازی خودکار ادامه پیدا می‌کند.',{loaded,total});return;}
  if(!this.lastKey){this.emit('camera','منتظر صحنهٔ اپلیکیشن هستیم','همگام‌سازی خودکار ادامه پیدا می‌کند.',{loaded,total});return;}
  if(this.camera.tracking===false||this.camera.placed===false){this.emit('scanning','اتصال برقرار است؛ مدل‌ها آماده‌اند','فرستنده در حال اسکن یا بازیابی ردیابی محیط است.',{loaded,total});return;}
  this.emit('connected','نمایش زنده برقرار است',total?'همهٔ مدل‌ها بارگذاری شدند.':'اتصال برقرار است؛ صحنهٔ فرستنده خالی است.',{loaded,total});
 }
 async retry(){if(!this.sessionId)return;this.requestData(true);await this.refresh();}
 stop(keep=false){if(this.fastChannel&&this.subscribed)void this.fastChannel.send({type:'broadcast',event:'unwatch',payload:{viewerId:this.clientId}}).catch(()=>{});this.subscribed=false;this.wanted=false;++this.epoch;this.sceneRevision=(this.sceneRevision||0)+1;this.sessionId=null;this.publisher=null;this.lastTransforms=null;if(!keep){this.lastKey=null;this.camera=null;this.studio.clear();this.standby();}if(this.fastChannel)void supabase.removeChannel(this.fastChannel);this.fastChannel=null;if(!keep)this.emit('idle','محیط سه‌بعدی آماده است','برای نمایش، «نمایش همین‌جا» را بزن.');return Promise.resolve();}
 destroy(){const closing=this.stop();clearInterval(this.timer);window.removeEventListener('online',this.onlineHandler);this.viewerCamera.dispose();this.grid.removeFromParent();this.grid.geometry.dispose();this.grid.material.dispose();return closing;}
}
