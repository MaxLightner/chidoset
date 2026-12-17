import * as THREE from './vendor/three.module.js';

// The same visible surfaces drive picking, outline and plan generation.
export function surfaces(item){
 const result=[];
 function walk(node){
  const data=node.userData;
  if(!node.visible||data.hidden||data.chidoBakedShadow||data.chidoCollider||
   data.tripo_prep_contact_shadow||data.tripo_prep_collision||data.selectionGuide||
   ['chido-model-load-fill','chido-contact-shadow','contact-shadow-receiver'].includes(node.name))return;
  if(node.isMesh&&(node.layers.mask&1)&&node!==data.collisionProxy&&!(node===item&&data.imported)){
   const mats=Array.isArray(node.material)?node.material:[node.material];
   if(mats.some(visibleMaterial))result.push(node);
  }
  for(const child of node.children)walk(child);
 }
 walk(item);return result;
}
const visibleMaterial=m=>m&&m.visible!==false&&(!m.transparent||m.opacity>0);
export function pickSurface(ray,items){
 let best=null;
 for(const item of items){
  for(const part of surfaces(item)){
   for(const hit of ray.intersectObject(part,false)){
    if(best&&hit.distance>=best.distance)break;
    if(Array.isArray(part.material)&&!visibleMaterial(part.material[hit.face?.materialIndex]))continue;
    best={...hit,object:item};break;
   }
  }
 }
 return best;
}

// One depth-tested, back-facing shell, sharing the selected model's buffers.
// Keep it separate from the imported visual so material tools never see it.
export function outlineFor(item){
 if(!item||item.userData.imported&&!item.userData.modelLoaded)return null;
 const parts=surfaces(item);
 if(!parts.length)return null;
 const group=new THREE.Group();
 group.name='selection-contour';group.userData.selectionGuide=true;
 const material=new THREE.ShaderMaterial({
  side:THREE.BackSide,depthTest:true,depthWrite:false,transparent:true,
  vertexShader:`
   void main(){
    vec4 p=modelViewMatrix*vec4(position,1.);
    vec3 n=normalMatrix*normal;
    p.xyz+=n/max(length(n),0.00001)*clamp(-p.z*0.0038,0.004,0.024);
    gl_Position=projectionMatrix*p;
   }`,
  fragmentShader:`
   void main(){
    gl_FragColor=vec4(1.,.54,.105,.96);
    #include <colorspace_fragment>
   }`
 });
 item.updateWorldMatrix(true,true);
 const inv=item.matrixWorld.clone().invert();
 for(const part of parts){
  const shell=new THREE.Mesh(part.geometry,material);
  shell.matrixAutoUpdate=false;shell.matrix.multiplyMatrices(inv,part.matrixWorld);
  shell.renderOrder=17;shell.raycast=()=>{};shell.userData.selectionGuide=true;
  group.add(shell);
 }
 item.add(group);
 group.release=()=>{group.removeFromParent();material.dispose();};
 return group;
}

// Virtual 3D has constant sensitivity; AR uses a gentle, bounded falloff.
const gains=[1,1,.93,.85,.78,.71,.65];
export function dragGain(distance,virtualMode=false){
 if(virtualMode)return 1;
 const d=Math.min(6,Math.max(1,distance)),i=Math.floor(d);
 return gains[i]+(d-i)*((gains[i+1]??gains[i])-gains[i]);
}
export function startDrag(e){
 return {kind:'object',x:e.clientX,y:e.clientY,moved:false};
}
// Relative screen deltas avoid unbounded floor intersections near the horizon.
// Finger-up discards any excess displacement; there is no delayed catch-up.
export function dragTarget(studio,e,target,g){
 const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(!g.moved&&Math.hypot(dx,dy)<5)return null;
 g.x=e.clientX;g.y=e.clientY;
 const camera=studio.activeCamera(),item=studio.selected;
 const eye=camera.getWorldPosition(new THREE.Vector3()),pos=item.getWorldPosition(new THREE.Vector3());
 const right=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
 right.y=0;if(right.lengthSq()<.0001)return null;
 right.normalize();
 const height=(studio.virtualMode?studio.renderer.domElement:target).getBoundingClientRect().height;
 const scale=4*dragGain(eye.distanceTo(pos),studio.virtualMode)/Math.max(240,height);
 const move=new THREE.Vector3(dx*right.x-dy*right.z,0,dx*right.z+dy*right.x).multiplyScalar(scale);
 if(!Number.isFinite(move.lengthSq())||!move.lengthSq())return null;
 if(!studio.virtualMode)move.clampLength(0,.18);
 g.moved=true;
 return studio.rootLocal(pos.add(move));
}

