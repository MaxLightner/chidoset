import {supabase,withLiveTimeout} from './chido-cloud.js';
import {recordRuntimeError} from './runtime-health.js?v=0.16.1';
import * as THREE from './vendor/three.module.js';
import {LiveViewCamera} from './live-view-camera.js?v=20261220motion1';
import {directAccountTopic,mergeScenePacket} from './live-broadcast.js?v=20261220live10';
const command=(client,action,request=null)=>withLiveTimeout(supabase.rpc('chido_direct_live',{p_role:'site',p_client:client,p_action:action,p_request:request,p_scene:null,p_camera:null})).then(({data,error})=>{if(error)throw error;return data;});
export class DirectLiveWatch{
 constructor(studio,{onState=()=>{},onCamera=()=>{}}={}){
  Object.assign(this,{studio,onState,onCamera,clientId:crypto.randomUUID(),userId:null,registered:false,sessionId:null,fastChannel:null,busy:false,epoch:0,lastKey:null,camera:null,wanted:false,desiredRequest:null,stopId:null,snapshotSeq:-1});
  studio.scene.background?.set('#ffffff');studio.renderer.setClearColor('#ffffff',1);studio.setPhotoMode(true);
  this.motion=new Map();this.transformSamples=new Map();this.sceneState=null;this.sceneParts=null;this.awaitingScene=true;this.lastSyncAt=0;
  this.viewerCamera=new LiveViewCamera(studio);
  this.cameraFrame=studio.onBeforeRender;
  this.motionFrame=(time,frame)=>{this.smoothTransforms(time);this.cameraFrame?.(time,frame);if(this.viewerCamera.hasPose)studio.updateRoomCutaway(false,studio.camera);};
  studio.onBeforeRender=this.motionFrame;
  this.grid=new THREE.GridHelper(10,20,0xdce4df,0xeaf0ec);studio.scene.add(this.grid);
  this.timer=setInterval(()=>{this.progress();void this.refresh();},1500);
  this.onlineHandler=()=>void this.refresh();window.addEventListener('online',this.onlineHandler);
  this.emit('idle','محیط سه‌بعدی آماده است','برای نمایش، «نمایش همین‌جا» را بزن.');
 }
 emit(phase,label,message='',extra={}){this.phase=phase;const state={phase,label,message,...extra},key=JSON.stringify(state);if(key!==this.lastState){this.lastState=key;if(this.grid)this.grid.visible=!this.camera;this.onState(state);}}
 standby(){this.studio.externalCameraState=null;this.viewerCamera.reset();const camera=this.studio.camera;camera.position.set(5.2,4.4,6);camera.lookAt(.6,0,-.5);this.viewerCamera.setFov(this.viewerCamera.fov);this.studio.resize();}
 setLensFov(degrees){return this.viewerCamera.setFov(degrees);}
 async register(userId){this.userId=userId;await this.refresh();}
 async start(userId){
  this.userId=userId;this.wanted=true;this.ended=false;this.desiredRequest=crypto.randomUUID();++this.epoch;
  this.disconnect();this.sessionId=null;this.snapshotSeq=-1;this.sceneState=null;this.sceneParts=null;this.awaitingScene=true;this.transformSamples.clear();this.lastSyncAt=0;
  this.emit('approval','در حال ارسال درخواست نمایش','منتظر تأیید روی تبلت بمان.');
  await this.refresh();
 }
 retireChannel(){
  const old=this.fastChannel;this.fastChannel=null;this.subscribed=false;
  if(old)this.retiringChannel=Promise.resolve(supabase.removeChannel(old)).catch(error=>console.warn('Watch channel cleanup',error)).finally(()=>{this.retiringChannel=null;});
 }
 disconnect(){this.retireChannel();this.approvedHost=null;}
 connectApproved(host,request){
  if(this.approvedHost!==host||this.sessionId!==request){
   this.disconnect();this.motion.clear();this.viewerCamera.reset();this.sessionId=request;this.approvedHost=host;this.lastSceneTimestamp=0;this.lastTransformTimestamp=0;this.lastLivePoseAt=0;this.camera=null;this.lastTransforms=null;this.snapshotSeq=-1;this.sceneState=null;this.sceneParts=null;this.transformSamples.clear();this.awaitingScene=true;this.lastSyncAt=0;
  }
  if(this.fastChannel||this.retiringChannel)return;
  const epoch=this.epoch;
  const channel=supabase.channel(directAccountTopic(request),{config:{private:true}});
  this.fastChannel=channel;
  const current=()=>this.epoch===epoch&&this.fastChannel===channel;
  channel.on('broadcast',{event:'pose'},m=>{if(current())this.applyCamera(m.payload);})
   .on('broadcast',{event:'transforms'},m=>{if(current())this.applyTransforms(m.payload);})
   .on('broadcast',{event:'scene'},m=>{if(current())this.applyScene(m.payload);})
   .subscribe((status,err)=>{ if(!current())return; if(status==='SUBSCRIBED'){this.subscribed=true;this.awaitingScene=true;this.requestScene(true);return;} if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){console.warn('Direct watch channel error',status,err);this.retireChannel();} });
 }
 requestScene(force=false){
  if(!this.subscribed||!this.fastChannel||!this.wanted||!this.sessionId)return;
  const now=performance.now();if(!force&&now-this.lastSyncAt<1000)return;this.lastSyncAt=now;
  void this.fastChannel.send({type:'broadcast',event:'sync',payload:{liveRequestId:this.sessionId,siteClientId:this.clientId}}).catch(error=>console.warn('Display resync unavailable',error));
 }
 async refresh(){
  if(!this.userId||this.busy||this.destroyed||navigator.onLine===false)return;
  this.busy=true;const epoch=this.epoch;
  try{
   let row=await command(this.clientId,this.registered?'status':'register');
   this.registered=true;
   if(this.destroyed||epoch!==this.epoch)return;
   if(!row.active){this.disconnect();this.ended=true;this.desiredRequest=null;this.emit('ended','این نشست سایت غیرفعال شد','با همین حساب سایت دیگری باز شده است. برای فعال‌کردن دوباره این صفحه را بازخوانی کن.');return;}
   if(this.stopId){const id=this.stopId;try{await command(this.clientId,'stop',id);if(this.stopId===id)this.stopId=null;}catch(error){console.warn('Display stop will retry',error);}}
   if(this.destroyed||epoch!==this.epoch||!this.wanted)return;
   if(this.desiredRequest){
    const id=this.desiredRequest;row=await command(this.clientId,'request',id);
    if(this.destroyed||epoch!==this.epoch){this.stopId=id;return;}
    this.desiredRequest=null;
   }
   if(!row.active){this.disconnect();this.ended=true;this.emit('ended','این نشست سایت غیرفعال شد','صفحه دیگری با همین حساب باز شده است.');return;}
   if(row.status==='ended'){this.disconnect();this.ended=true;this.emit('ended','نمایش پایان یافت','برای شروع مجدد، درخواست تازه بفرست.');return;}
   if(row.status!=='approved'||!row.device_client||!row.request_id){
    this.disconnect();this.sessionId=row.request_id;this.ended=false;
    this.emit('approval',row.device_client?'در انتظار تأیید تبلت':'در انتظار ورود دستگاه فرستنده','روی دستگاه فرستنده «شروع نمایش» را بزن.');return;
   }
   this.ended=false;this.connectApproved(row.device_client,row.request_id);
   // Status checks control approval; the scene itself only arrives by Realtime.
   if(this.awaitingScene||!this.lastLivePoseAt||performance.now()-this.lastLivePoseAt>2500)this.requestScene();
   this.progress();
  }catch(error){if(epoch===this.epoch){recordRuntimeError('direct-watch-read',error);if(this.wanted)this.emit(this.lastKey?'stale':'error','در انتظار اتصال؛ آخرین صحنه حفظ شد','همگام‌سازی خودکار ادامه پیدا می‌کند.');}}
  finally{this.busy=false;if(!this.destroyed&&epoch!==this.epoch)void this.refresh();}
 }
 acceptPublisher(state){
  if(!this.wanted||!state||state.waiting||!Number.isFinite(Number(state.timestamp))||Number(state.timestamp)<=0)return false;
  return !this.ended&&!!this.approvedHost&&state.publisherClientId===this.approvedHost&&state.liveRequestId===this.sessionId;
 }
 applyScene(state){
  if(!this.acceptPublisher(state))return;
  if(Number(state.timestamp||0)<this.lastSceneTimestamp)return;
  if(Number.isInteger(state.partCount)){
   const {partIndex,partCount,chunk}=state;if(partCount<1||partCount>512||partIndex<0||partIndex>=partCount||typeof chunk!=='string')return;
   const key=state.sceneRevision+':'+state.timestamp;
   if(this.sceneParts?.key!==key)this.sceneParts={key,parts:new Map(),count:partCount};
   const buffer=this.sceneParts;if(buffer.count!==partCount)return;buffer.parts.set(partIndex,chunk);
   if(buffer.parts.size!==partCount)return;
   try{state=JSON.parse(Array.from({length:partCount},(_,i)=>buffer.parts.get(i)).join(''));}catch{this.sceneParts=null;this.awaitingScene=true;this.requestScene();return;}
   this.sceneParts=null;if(!this.acceptPublisher(state))return;
  }
  const merged=mergeScenePacket(this.sceneState,state);
  if(!merged){this.awaitingScene=true;this.requestScene();return;}
  const isPatch=!!state.changes,containsItems=!isPatch||Object.hasOwn(state.changes,'items');state=merged;
  // Structural packets may cross newer movement packets; preserve the latest instance poses.
  state={...state,items:(state.items||[]).map(item=>{const sample=this.transformSamples.get(item.id);return sample&&sample.item.index===item.index&&sample.timestamp>Number(state.timestamp)?{...item,...sample.item}:item;})};
  this.sceneState=state;if(!isPatch)this.awaitingScene=false;
  if(containsItems){const ids=new Set(state.items.map(item=>item.id));for(const id of this.transformSamples.keys())if(!ids.has(id))this.transformSamples.delete(id);}
  // Floor tracking can move continuously; it must not destroy/reload the same models.
  const key=JSON.stringify({items:state.items?.map(({position,rotation,hidden,...item})=>item),cloudProducts:state.cloudProducts,liveMaterials:state.liveMaterials,architecture:state.architecture,whiteFloor:state.whiteFloor});
  if(key===this.lastKey){
   if(containsItems)this.applyTransforms(state);
   this.lastSceneTimestamp=Math.max(this.lastSceneTimestamp||0,Number(state.timestamp||0));
   if(state.spatial){this.studio.model.restore(state.spatial);this.studio.syncSpatial();}
   if(Number(state.timestamp||0)>=Number(this.camera?.timestamp||0)&&Array.isArray(state.floorPose)&&state.floorPose.length===16&&state.floorPose.every(Number.isFinite)){const frame=this.studio.floorFrame;frame.matrix.fromArray(state.floorPose).decompose(frame.position,frame.quaternion,frame.scale);frame.updateMatrixWorld(true);}
   this.studio.root.visible=true;
   return;
  }
  this.lastSceneTimestamp=Number(state.timestamp||0);this.lastKey=key;const revision=(this.sceneRevision||0)+1;this.sceneRevision=revision;
  this.studio.syncLiveState(Number(state.timestamp||0)<Number(this.camera?.timestamp||0)?{...state,floorPose:this.camera.floorPose}:state);this.studio.setPhotoMode(true);this.studio.scene.background?.set('#ffffff');this.loadStarted=Date.now();
  if(containsItems)for(const item of state.items){const prior=this.transformSamples.get(item.id);if(!prior||prior.timestamp<=Number(state.timestamp))this.transformSamples.set(item.id,{item:{id:item.id,index:item.index,position:item.position,rotation:item.rotation,hidden:item.hidden},timestamp:Number(state.timestamp)});}
  const newer=[...this.transformSamples.values()].filter(sample=>sample.timestamp>Number(state.timestamp||0)).map(sample=>sample.item);
  if(newer.length)this.applyTransforms({...state,items:newer},true);
  void Promise.allSettled(this.studio.items.map(item=>item.userData.loadPromise).filter(Boolean)).then(()=>{if(this.sceneRevision===revision&&this.wanted)this.progress();});
  this.progress();
 }
 applyCamera(state,live=true){
  if(!this.acceptPublisher(state))return;
  if(this.camera&&Number(state.timestamp)<Number(this.camera.timestamp))return;
  if(!this.viewerCamera.setPose(state))return;
  const prior=this.camera;this.camera=state;if(live)this.lastLivePoseAt=performance.now();this.onCamera(state);
   if(!prior||prior.tracking!==state.tracking||prior.placed!==state.placed||['stale','camera','scanning'].includes(this.phase))this.progress();
 }
 applyTransforms(state,replay=false){
  if(!this.acceptPublisher(state)||!Array.isArray(state.items))return;
  if(!replay){
   state={...state,items:state.items.filter(item=>Number(state.timestamp)>=(this.transformSamples.get(item.id)?.timestamp||0))};
   this.lastTransformTimestamp=Math.max(this.lastTransformTimestamp,Number(state.timestamp||0));this.lastTransforms=state;
   for(const item of state.items)this.transformSamples.set(item.id,{item,timestamp:Number(state.timestamp)});
   if(this.sceneState){const latest=new Map(state.items.map(item=>[item.id,item]));this.sceneState={...this.sceneState,items:this.sceneState.items.map(item=>{const next=latest.get(item.id);return next&&next.index===item.index?{...item,...next}:item;})};}
  }
  const byId=new Map(this.studio.items.map(item=>[item.userData.id,item]));
  for(const item of state.items){
   const mesh=byId.get(item.id);
   if(!mesh||mesh.userData.index!==item.index||!Array.isArray(item.position)||item.position.length!==3||!item.position.every(Number.isFinite))continue;
   const target=new THREE.Vector3().fromArray(item.position);
   if(replay){mesh.position.copy(target);if(Number.isFinite(item.rotation))mesh.rotation.y=item.rotation;this.motion.delete(item.id);}
   else this.motion.set(item.id,{mesh,position:target,rotation:Number.isFinite(item.rotation)?item.rotation:mesh.rotation.y});
   if(typeof item.hidden==='boolean'){mesh.userData.hidden=item.hidden;mesh.visible=!item.hidden;}
  }
 }
 smoothTransforms(time=performance.now()){
  const dt=this.motionTime?Math.min(60,Math.max(0,time-this.motionTime)):16;this.motionTime=time;
  const alpha=1-Math.exp(-dt/35);
  for(const [id,target] of this.motion){
   const mesh=target.mesh;if(!mesh.parent){this.motion.delete(id);continue;}
   mesh.position.lerp(target.position,alpha);
   const turn=Math.atan2(Math.sin(target.rotation-mesh.rotation.y),Math.cos(target.rotation-mesh.rotation.y));
   mesh.rotation.y+=turn*alpha;
   if(mesh.position.distanceToSquared(target.position)<1e-8&&Math.abs(turn)<1e-4){mesh.position.copy(target.position);mesh.rotation.y=target.rotation;this.motion.delete(id);}
  }
 }
 progress(){
  if(!this.wanted||this.ended||!this.approvedHost)return;
  const items=this.studio.items.filter(item=>item.userData.imported),failed=items.filter(item=>item.userData.loadError),loaded=items.filter(item=>item.userData.modelLoaded).length,total=items.length;
  if(failed.length){this.emit('model-error','بعضی مدل‌ها بارگذاری نشدند','با «تلاش دوباره» دریافت مدل‌ها را تکرار کن.',{loaded,total});return;}
  if(loaded<total){this.emit('loading','در حال بارگذاری مدل‌ها',loaded+' از '+total+' مدل آماده است.',{loaded,total});return;}
  if(!this.camera||!this.lastLivePoseAt||performance.now()-this.lastLivePoseAt>8000){this.emit(this.lastKey?'stale':'camera',this.lastKey?'در انتظار اینترنت؛ آخرین صحنه حفظ شد':'منتظر نمای تازهٔ اپلیکیشن هستیم','همگام‌سازی خودکار ادامه پیدا می‌کند.',{loaded,total});return;}
  if(!this.lastKey){this.emit('camera','منتظر صحنهٔ اپلیکیشن هستیم','همگام‌سازی خودکار ادامه پیدا می‌کند.',{loaded,total});return;}
  if(this.camera.tracking===false||this.camera.placed===false){this.emit('scanning','اتصال برقرار است؛ مدل‌ها آماده‌اند','فرستنده در حال اسکن یا بازیابی ردیابی محیط است.',{loaded,total});return;}
  this.emit('connected','نمایش زنده برقرار است',total?'همهٔ مدل‌ها بارگذاری شدند.':'اتصال برقرار است؛ صحنهٔ فرستنده خالی است.',{loaded,total});
 }
 async retry(){if(this.ended&&this.registered){this.ended=false;return this.start(this.userId);}this.studio.retryMissingMaterials?.();this.awaitingScene=true;this.requestScene(true);await this.refresh();}
 stop(keep=false){
  const id=this.desiredRequest||this.sessionId;if(id)this.stopId=id;
  this.desiredRequest=null;this.wanted=false;this.ended=false;++this.epoch;this.sceneRevision=(this.sceneRevision||0)+1;this.sessionId=null;this.disconnect();this.lastTransforms=null;this.motion.clear();this.transformSamples.clear();this.sceneState=null;this.sceneParts=null;this.awaitingScene=true;
  if(!keep){this.lastKey=null;this.camera=null;this.studio.clear();this.standby();this.emit('idle','محیط سه‌بعدی آماده است','برای نمایش، «نمایش همین‌جا» را بزن.');}
  return this.refresh();
 }
 async leave(){if(this.registered)try{await command(this.clientId,'leave');}catch(error){console.warn('Display leave unavailable',error);}}
 destroy(){this.destroyed=true;++this.epoch;this.disconnect();clearInterval(this.timer);window.removeEventListener('online',this.onlineHandler);this.studio.onBeforeRender=this.cameraFrame;this.motion.clear();this.viewerCamera.dispose();this.grid.removeFromParent();this.grid.geometry.dispose();this.grid.material.dispose();}
}
