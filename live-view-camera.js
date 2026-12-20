import * as THREE from './vendor/three.module.js';

export class LiveViewCamera{
 constructor(studio,{fov=60}={}){
  this.studio=studio;this.pose=null;this.hasPose=false;this.fov=fov;
  this.currentPosition=new THREE.Vector3();this.currentQuaternion=new THREE.Quaternion();
  this.trackedPosition=new THREE.Vector3();this.trackedQuaternion=new THREE.Quaternion();
  this.floorMatrix=new THREE.Matrix4();this.lastFrame=0;
  this.previousFrame=studio.onBeforeRender;
  studio.onBeforeRender=(time,frame)=>{this.tick(time);this.previousFrame?.(time,frame);};
  this.setFov(fov);
 }
 setFov(degrees){this.fov=Math.max(45,Math.min(100,Number(degrees)||60));const camera=this.studio.camera;camera.fov=this.fov;camera.zoom=1;camera.near=.02;camera.far=120;camera.updateProjectionMatrix();return this.fov;}
 reset(){this.pose=null;this.hasPose=false;this.lastFrame=0;}
 setPose(state){
  if(!Array.isArray(state?.position)||state.position.length!==3||!state.position.every(Number.isFinite)||!Array.isArray(state.quaternion)||state.quaternion.length!==4||!state.quaternion.every(Number.isFinite))return false;
  const first=!this.hasPose;
  this.currentPosition.fromArray(state.position);this.currentQuaternion.fromArray(state.quaternion).normalize();this.pose=state;this.hasPose=true;
  if(Array.isArray(state.floorPose)&&state.floorPose.length===16&&state.floorPose.every(Number.isFinite)){this.floorMatrix.fromArray(state.floorPose).decompose(this.studio.floorFrame.position,this.studio.floorFrame.quaternion,this.studio.floorFrame.scale);this.studio.floorFrame.updateMatrixWorld(true);}
  this.studio.root.visible=true;
  if(first){this.trackedPosition.copy(this.currentPosition);this.trackedQuaternion.copy(this.currentQuaternion);this.frameCamera();}
  return true;
 }
 // The browser follows the tablet pose; never reframe around furniture.
 frameCamera(){
  const camera=this.studio.camera;
  camera.position.copy(this.trackedPosition);camera.quaternion.copy(this.trackedQuaternion);camera.updateMatrixWorld(true);
 }
 tick(time=performance.now()){
  if(!this.hasPose)return;const dt=this.lastFrame?Math.min(50,Math.max(1,time-this.lastFrame)):16;this.lastFrame=time;
  const alpha=1-Math.exp(-dt/18);
  this.trackedPosition.lerp(this.currentPosition,alpha);this.trackedQuaternion.slerp(this.currentQuaternion,alpha);
  if(this.trackedPosition.distanceToSquared(this.currentPosition)<1e-10)this.trackedPosition.copy(this.currentPosition);
  if(this.trackedQuaternion.angleTo(this.currentQuaternion)<1e-5)this.trackedQuaternion.copy(this.currentQuaternion);
  this.frameCamera();
 }
 dispose(){this.studio.onBeforeRender=this.previousFrame;}
}
