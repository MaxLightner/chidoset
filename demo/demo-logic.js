// Demo-only actions: the procedural catalog has explicit body and wood leg meshes.
export function roleMaterials(item, role) {
  const index=item?.userData?.index;
  if(!item || ![0,1,2,3].includes(index)) return [];
  let nodes=[];
  if(role==='fabric' && index!==2) nodes=[item];
  if(role==='wood') {
    const feet=item.getObjectByName?.('wooden-legs');
    nodes=index===2?[item,feet]:[feet];
  }
  return [...new Set(nodes.filter(Boolean).flatMap(n=>Array.isArray(n.material)?n.material:[n.material]).filter(m=>m?.color))];
}
export function changeRole(item,role,color) {
  const materials=roleMaterials(item,role);
  if(!materials.length) return false;
  const next=String(color).replace(/^#/,'').toLowerCase();
  const changed=materials.some(m=>m.color.getHexString()!==next);
  if(!changed) return false;
  for(const m of materials) m.color.set(color);
  item.userData.demoSwatches??={};
  item.userData.demoSwatches[role]=color;
  return true;
}
export function poseOf(item) {
  if(!item) return null;
  return {id:item.userData.id,x:item.position.x,z:item.position.z,yaw:item.rotation.y};
}
export function movementFrom(before,after) {
  if(!before||!after||before.id!==after.id)return {distance:0,angle:0};
  return {distance:Math.hypot(after.x-before.x,after.z-before.z),angle:Math.abs(Math.atan2(Math.sin(after.yaw-before.yaw),Math.cos(after.yaw-before.yaw)))};
}
