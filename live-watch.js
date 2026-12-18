import {supabase,withLiveTimeout} from './chido-cloud.js?v=20261215session34';
import {recordRuntime,recordRuntimeError} from './runtime-health.js?v=0.16.1';
import * as THREE from './vendor/three.module.js';
import {LiveViewCamera} from './live-view-camera.js?v=20261211showroom2';
import {directLiveTopic} from './live-broadcast.js?v=20261218approval2';
export class DirectLiveWatch{
 constructor(studio,{onState=()=>{},onCamera=()=>{}}={}){
  Object.assign(this,{studio,onState,onCamera,clientId:crypto.randomUUID(),sessionId:null,userId:null,request:null,channel:null,fastChannel:null,fastTopic:null,busy:false,starting:false,epoch:0,lastKey:null,camera:null,wanted:false});
  studio.scene.background?.set('#ffffff');studio.renderer.setClearColor('#ffffff',1);studio.setPhotoMode(true);
  this.viewerCamera=new LiveViewCamera(studio);
  this.grid=new THREE.GridHelper(10,20,0xdce4df,0xeaf0ec);studio.scene.add(this.grid);
  this.timer=setInterval(()=>{this.requestData();this.progress();void this.refresh();},2200);this.onlineHandler=()=>{this.requestData(true);void this.refresh();};window.addEventListener('online',this.onlineHandler);
  this.emit('idle','محیط سه‌بعدی آماده است','برای نمایش، «نمایش همین‌جا» را بزن.');
 }
 emit(phase,label,message='',extra={}){this.phase=phase;const state={phase,label,message,...extra},key=JSON.stringify(state);if(key!==this.lastState){this.lastState=key;if(this.grid)this.grid.visible=!this.camera;this.onState(state);}}
 standby(){this.studio.externalCameraState=null;this.viewerCamera.reset();const camera=this.studio.camera;camera.position.set(5.2,4.4,6);camera.lookAt(.6,0,-.5);this.viewerCamera.setFov(this.viewerCamera.fov);this.studio.resize();}
 setLensFov(degrees){return this.viewerCamera.setFov(degrees);}
 async requestData(){
  if(!this.wanted||!this.sessionId||!this.userId||this.request||this.starting||navigator.onLine===false||this.ended)return;
  this.starting=true;const epoch=this.epoch,sessionId=this.sessionId,clientId=this.clientId,userId=this.userId;
  try{
   const fields='id,status,host_client_id,created_at';
   const found=await withLiveTimeout(supabase.from('live_view_requests').select(fields).eq('session_id',sessionId).eq('requester_id',userId).eq('client_id',clientId).order('created_at',{ascending:false}).limit(1).maybeSingle());
   if(found.error)throw found.error;
   if(epoch!==this.epoch)return;
   const result=found.data?found:await withLiveTimeout(supabase.from('live_view_requests').insert({session_id:sessionId,requester_id:userId,client_id:clientId}).select(fields).single());
   if(result.error)throw result.error;
   if(epoch!==this.epoch){if(result.data)void this.endRequest(result.data.id);return;}
   this.request=result.data;this.requestSeenAt=performance.now();this.emit('approval','در انتظار تأیید تبلت','روی دستگاه فرستنده «شروع نمایش» را بزن.');
  }catch(error){if(epoch===this.epoch){recordRuntimeError('live-request-create',error);this.emit('error','ارسال درخواست انجام نشد','در حال تلاش مجدد برای ارسال درخواست…');}}
  finally{this.starting=false;}
 }
 async start(sessionId,userId,force=false){
  if(!force&&this.wanted&&this.sessionId===sessionId){void this.refresh();return;}
  const keep=this.wanted&&!!this.lastKey;this.stop(keep);this.wanted=true;this.sessionId=sessionId;this.userId=userId;this.clientId=crypto.randomUUID();this.request=null;this.ended=false;this.approvedHost=null;
  this.lastSceneTimestamp=0;this.lastTransformTimestamp=0;this.lastLivePoseAt=0;this.publisher=null;
  this.emit('approval','در حال ارسال درخواست نمایش','منتظر تأیید روی تبلت بمان.');
  await this.requestData();await this.refresh();
 }
 connectApproved(host,epoch){
  if(this.approvedHost===host&&this.fastChannel)return;
  if(this.fastChannel)void supabase.removeChannel(this.fastChannel);
  this.approvedHost=host;this.publisher=host;
  this.fastChannel=supabase.channel(directLiveTopic(this.sessionId),{config:{private:true}})
   .on('broadcast',{event:'pose'},m=>{if(this.epoch===epoch)this.applyCamera(m.payload);})
   .on('broadcast',{event:'transforms'},m=>{if(this.epoch===epoch)this.applyTransforms(m.payload);})
   .on('broadcast',{event:'scene'},m=>{if(this.epoch===epoch)this.applyScene(m.payload);})
   .subscribe(status=>{if(this.epoch!==epoch)return;this.subscribed=status==='SUBSCRIBED';if(this.subscribed)void this.refresh();else if(this.lastKey)this.emit('stale','در انتظار اینترنت؛ آخرین صحنه حفظ شد');});
 }
 async endRequest(id){try{const {error}=await withLiveTimeout(supabase.from('live_view_requests').update({status:'ended'}).eq('id',id).in('status',['requested','approved','seen']));if(error)throw error;}catch(error){console.warn('Live request close failed',error);}}
 async refresh(){
  if(!this.wanted||!this.sessionId||this.busy||this.ended)return;
  if(!this.request){await this.requestData();if(!this.request)return;}
  this.busy=true;const epoch=this.epoch,sessionId=this.sessionId;
  try{
   const result=await withLiveTimeout(supabase.from('live_view_requests').select('id,status,host_client_id,created_at').eq('id',this.request.id).eq('session_id',sessionId).single());
   if(epoch!==this.epoch)return;
   if(result.error)throw result.error;
   this.request=result.data;
   if(['ended','rejected'].includes(this.request.status)){
    this.ended=true;this.approvedHost=null;if(this.fastChannel)void supabase.removeChannel(this.fastChannel);this.fastChannel=null;
    this.emit('ended','نمایش پایان یافت','برای شروع مجدد، درخواست تازه بفرست.');return;
   }
   if(this.request.status!=='approved'||!this.request.host_client_id){
    if(performance.now()-this.requestSeenAt>300000){this.ended=true;void this.endRequest(this.request.id);this.emit('ended','مهلت درخواست تمام شد','درخواست تازه بفرست.');return;}
    this.emit('approval','در انتظار تأیید تبلت','روی دستگاه فرستنده «شروع نمایش» را بزن.');return;
   }
   this.connectApproved(this.request.host_client_id,epoch);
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
  return !this.ended&&!!this.approvedHost&&state.publisherClientId===this.approvedHost;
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
  if(!this.wanted||this.ended||!this.approvedHost)return;
  const items=this.studio.items.filter(item=>item.userData.imported),failed=items.filter(item=>item.userData.loadError),loaded=items.filter(item=>item.userData.modelLoaded).length,total=items.length;
  if(failed.length){this.emit('model-error','بعضی مدل‌ها بارگذاری نشدند','با «تلاش دوباره» دریافت مدل‌ها را تکرار کن.',{loaded,total});return;}
  if(loaded<total){this.emit('loading','در حال بارگذاری مدل‌ها',loaded+' از '+total+' مدل آماده است.',{loaded,total});return;}
  if(!this.camera||!this.lastLivePoseAt||Date.now()-this.lastLivePoseAt>8000){this.emit(this.lastKey?'stale':'camera',this.lastKey?'در انتظار اینترنت؛ آخرین صحنه حفظ شد':'منتظر نمای تازهٔ اپلیکیشن هستیم','همگام‌سازی خودکار ادامه پیدا می‌کند.',{loaded,total});return;}
  if(!this.lastKey){this.emit('camera','منتظر صحنهٔ اپلیکیشن هستیم','همگام‌سازی خودکار ادامه پیدا می‌کند.',{loaded,total});return;}
  if(this.camera.tracking===false||this.camera.placed===false){this.emit('scanning','اتصال برقرار است؛ مدل‌ها آماده‌اند','فرستنده در حال اسکن یا بازیابی ردیابی محیط است.',{loaded,total});return;}
  this.emit('connected','نمایش زنده برقرار است',total?'همهٔ مدل‌ها بارگذاری شدند.':'اتصال برقرار است؛ صحنهٔ فرستنده خالی است.',{loaded,total});
 }
 async retry(){if(!this.sessionId)return;if(this.ended||(this.request&&['approval','stale','camera'].includes(this.phase)))return this.start(this.sessionId,this.userId,true);await this.requestData();await this.refresh();}
 stop(keep=false){if(this.request?.id)void this.endRequest(this.request.id);this.request=null;this.approvedHost=null;this.ended=false;this.subscribed=false;this.wanted=false;++this.epoch;this.sceneRevision=(this.sceneRevision||0)+1;this.sessionId=null;this.publisher=null;this.lastTransforms=null;if(!keep){this.lastKey=null;this.camera=null;this.studio.clear();this.standby();}if(this.fastChannel)void supabase.removeChannel(this.fastChannel);this.fastChannel=null;if(!keep)this.emit('idle','محیط سه‌بعدی آماده است','برای نمایش، «نمایش همین‌جا» را بزن.');return Promise.resolve();}
 destroy(){const closing=this.stop();clearInterval(this.timer);window.removeEventListener('online',this.onlineHandler);this.viewerCamera.dispose();this.grid.removeFromParent();this.grid.geometry.dispose();this.grid.material.dispose();return closing;}
}
