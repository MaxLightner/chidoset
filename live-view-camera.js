import * as THREE from './vendor/three.module.js';

export class LiveViewCamera{
 constructor(studio,{fov=60}={}){
  this.studio=studio;this.pose=null;this.hasPose=false;this.fov=fov;
  this.currentPosition=new THREE.Vector3();this.previousPosition=new THREE.Vector3();
  this.currentQuaternion=new THREE.Quaternion();this.previousQuaternion=new THREE.Quaternion();
  this.predictedPosition=new THREE.Vector3();this.predictedQuaternion=new THREE.Quaternion();
  this.trackedPosition=new THREE.Vector3();this.trackedQuaternion=new THREE.Quaternion();
  this.deltaPosition=new THREE.Vector3();this.floorMatrix=new THREE.Matrix4();this.inverseRotation=new THREE.Quaternion();this.corner=new THREE.Vector3();this.back=new THREE.Vector3();
  this.lastArrival=0;this.sampleInterval=40;this.lastFrame=0;this.offset=0;
  this.previousFrame=studio.onBeforeRender;
  studio.onBeforeRender=(time,frame)=>{this.tick(time);this.previousFrame?.(time,frame);};
  this.setFov(fov);
 }
 setFov(degrees){this.fov=Math.max(45,Math.min(100,Number(degrees)||60));const camera=this.studio.camera;camera.fov=this.fov;camera.zoom=1;camera.near=.02;camera.far=120;camera.updateProjectionMatrix();return this.fov;}
 reset(){this.pose=null;this.hasPose=false;this.lastArrival=0;this.lastFrame=0;this.offset=0;}
 setPose(state){
  if(!Array.isArray(state?.position)||state.position.length!==3||!state.position.every(Number.isFinite)||!Array.isArray(state.quaternion)||state.quaternion.length!==4||!state.quaternion.every(Number.isFinite))return false;
  const now=performance.now(),first=!this.hasPose;
  if(!first){this.previousPosition.copy(this.currentPosition);this.previousQuaternion.copy(this.currentQuaternion);const interval=now-this.lastArrival;if(interval>=12&&interval<400)this.sampleInterval=THREE.MathUtils.lerp(this.sampleInterval,interval,.25);}
  this.currentPosition.fromArray(state.position);this.currentQuaternion.fromArray(state.quaternion).normalize();this.pose=state;this.lastArrival=now;this.hasPose=true;
  if(Array.isArray(state.floorPose)&&state.floorPose.length===16&&state.floorPose.every(Number.isFinite)){this.floorMatrix.fromArray(state.floorPose).decompose(this.studio.floorFrame.position,this.studio.floorFrame.quaternion,this.studio.floorFrame.scale);this.studio.floorFrame.updateMatrixWorld(true);}
  this.studio.root.visible=true;
  if(first){this.previousPosition.copy(this.currentPosition);this.previousQuaternion.copy(this.currentQuaternion);this.trackedPosition.copy(this.currentPosition);this.trackedQuaternion.copy(this.currentQuaternion);this.frameCamera(16);}
  return true;
 }
 fitOffset(){
  const camera=this.studio.camera,tanV=Math.tan(THREE.MathUtils.degToRad(this.fov)/2)*.92,tanH=tanV*Math.max(.1,camera.aspect||1);
  this.inverseRotation.copy(this.trackedQuaternion).invert();let required=0;
  for(const mesh of this.studio.items||[]){
   if(mesh.userData?.hidden||mesh.visible===false)continue;
   const size=mesh.userData?.product?.size;if(!Array.isArray(size)||size.length!==3||!size.every(n=>Number.isFinite(n)&&n>0))continue;
   mesh.updateWorldMatrix(true,false);
   for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5]){
    this.corner.set(x*size[0],y*size[1],z*size[2]).applyMatrix4(mesh.matrixWorld).sub(this.trackedPosition).applyQuaternion(this.inverseRotation);
    required=Math.max(required,this.corner.z+Math.abs(this.corner.x)/tanH,this.corner.z+Math.abs(this.corner.y)/tanV,this.corner.z+.12);
   }
  }return required;
 }
 frameCamera(dt){
  const camera=this.studio.camera,needed=Math.min(.6,this.fitOffset()*.15);
  this.offset=needed>=this.offset?needed:THREE.MathUtils.lerp(this.offset,needed,1-Math.exp(-dt/150));
  this.back.set(0,0,this.offset).applyQuaternion(this.trackedQuaternion);
  camera.position.copy(this.trackedPosition).add(this.back);camera.quaternion.copy(this.trackedQuaternion);
  const far=Math.max(120,this.offset+80);if(camera.far!==far){camera.far=far;camera.updateProjectionMatrix();}camera.updateMatrixWorld(true);
 }
 tick(time=performance.now()){
  if(!this.hasPose)return;const dt=this.lastFrame?Math.min(50,Math.max(1,time-this.lastFrame)):16;this.lastFrame=time;
  const elapsed=Math.max(0,performance.now()-this.lastArrival),lead=elapsed<100?Math.min(28,elapsed):0,interval=Math.max(20,this.sampleInterval);
  const delta=this.deltaPosition.subVectors(this.currentPosition,this.previousPosition),maxStep=interval*.004;if(delta.length()>maxStep)delta.setLength(maxStep);
  this.predictedPosition.copy(this.currentPosition).addScaledVector(delta,lead/interval);
  this.predictedQuaternion.copy(this.previousQuaternion).slerp(this.currentQuaternion,Math.min(1.45,1+lead/interval));
  const alpha=1-Math.exp(-dt/18);this.trackedPosition.lerp(this.predictedPosition,alpha);this.trackedQuaternion.slerp(this.predictedQuaternion,alpha);this.frameCamera(dt);
 }
 dispose(){this.studio.onBeforeRender=this.previousFrame;}
}
