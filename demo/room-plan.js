import {validPolygon} from './architecture-geometry.js?v=0.9.0';
// Chido room planner: metric model shared by 2D editing and the existing AR scene.
// Local X/Z coordinates; no independent renderer or camera is created here.
export const ROOM_SPECS=Object.freeze({
 win_tall_1:{label:'پنجره قدی ۱ متر',width:1,sill:.14,height:2.58,kind:'window',color:'#39a9df'},
 win_tall_25:{label:'پنجره قدی ۲٫۵ متر',width:2.5,sill:.14,height:2.58,kind:'window',color:'#2584ba'},
 win_std_2:{label:'پنجره ۲ متر · اوکابه ۱٫۱',width:2,sill:1.10,height:1.62,kind:'window',color:'#72bfdc'},
 door:{label:'در ورودی',width:1,sill:0,height:2.22,kind:'door',color:'#df9d38'},
 hallway:{label:'بازشوی راهرو ۱٫۳ متر',width:1.3,sill:0,height:3,kind:'hallway',color:'#b88767'},
 kitchen:{label:'اپن آشپزخانه ۳ متر',width:3,sill:0,height:2.42,kind:'kitchen',color:'#40ae86'},
 tv:{label:'محل تلویزیون',width:2.2,sill:0,height:2.86,kind:'tv',color:'#936cc7'}
});
export const ROOM_WALLS=['north','south','west','east'];
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const number=(x)=>Number.isFinite(Number(x))?Number(x):NaN;
const cm=n=>Math.round(n*100)/100;
export function defaultRoomPlan(){return {version:1,w:6.8,d:5.8,elements:[],columns:[],hiddenWalls:[],tvChannel:'nature',tvOn:true,consoleFinish:'walnut',roomLook:{daylight:1,ibl:.42,plasterDetail:1},structureMode:'room'};}
// All consumers use the same boundary, including openings, selection and mesh generation.
const baseOutline=plan=>[
 {x:-plan.w/2,z:-plan.d/2,id:'north'},{x:plan.w/2,z:-plan.d/2,id:'east'},
 {x:plan.w/2,z:plan.d/2,id:'south'},{x:-plan.w/2,z:plan.d/2,id:'west'}
];
const pointEq=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)<.015;
const onAxis=(a,b)=>Math.abs(a.x-b.x)<.005||Math.abs(a.z-b.z)<.005;
export function roomOutline(plan){return plan.outline?.length>=4?plan.outline:baseOutline(plan);}
export function roomWalls(plan,{includeHidden=false}={}){
 if(!plan||plan.structureMode==='floor')return [];
 if(plan.structureMode==='walls')return (plan.wallSegments||[]).map((v,i)=>({...v,id:'free-wall-'+i,normal:[0,0]}));
 return roomOutline(plan).map((a,i,outline)=>{
  const b=outline[(i+1)%outline.length],dx=b.x-a.x,dz=b.z-a.z,L=Math.hypot(dx,dz),normal=[dz/L,-dx/L];
  // Canonical ascending along-axis preserves legacy opening coordinates.
  const [p,q]=dx<-.005||dz<-.005?[b,a]:[a,b];
  return {id:a.id,x1:p.x,z1:p.z,x2:q.x,z2:q.z,normal};
 }).filter(w=>includeHidden||!plan.hiddenWalls?.includes(w.id));
}
export function wallLength(plan,wall){const w=roomWalls(plan,{includeHidden:true}).find(v=>v.id===wall);return w?Math.hypot(w.x2-w.x1,w.z2-w.z1):0;}
export function wallAnchor(plan,wall,u){
 const w=roomWalls(plan,{includeHidden:true}).find(v=>v.id===wall),L=w&&Math.hypot(w.x2-w.x1,w.z2-w.z1);
 return L?{x:w.x1+(w.x2-w.x1)*u/L,z:w.z1+(w.z2-w.z1)*u/L}:null;
}
export function elementSpec(el){const base=ROOM_SPECS[typeof el==='string'?el:el?.type];if(!base)return null;return {...base,width:typeof el==='object'&&Number.isFinite(el.width)?el.width:base.width};}
export function projectRoomWall(w,p){
 const dx=w.x2-w.x1,dz=w.z2-w.z1,L=Math.hypot(dx,dz);if(L<.001)return null;
 const u=clamp(((p.x-w.x1)*dx+(p.z-w.z1)*dz)/L,0,L),x=w.x1+dx*u/L,z=w.z1+dz*u/L;
 return {wall:w.id,u,point:{x,z},distance:Math.hypot(x-p.x,z-p.z),length:L};
}
export function nearestRoomWall(plan,point,max=.65){
 return roomWalls(plan).map(w=>projectRoomWall(w,point)).filter(v=>v&&v.distance<=max).sort((a,b)=>a.distance-b.distance)[0]||null;
}
export const ROOM_EDGE_CLEARANCE=.06,ROOM_ELEMENT_GAP=.02;
export function canPlaceRoomElement(plan,candidate,others=plan.elements){
 const s=elementSpec(candidate),len=wallLength(plan,candidate?.wall);
 if(!s||!len||!Number.isFinite(candidate?.u)||(candidate.width!==undefined&&!Number.isFinite(candidate.width))||!Number.isFinite(s.width)||s.width<.3||s.width>14)return {valid:false,reason:'آیتم یا پهنا معتبر نیست.'};
 if(plan.hiddenWalls?.includes(candidate.wall)||plan.structureMode==='floor')return {valid:false,reason:'این دیوار قابل استفاده نیست.'};
 const half=s.width/2;
 if(s.width>len-2*ROOM_EDGE_CLEARANCE+.001||candidate.u-half<ROOM_EDGE_CLEARANCE-.001||candidate.u+half>len-ROOM_EDGE_CLEARANCE+.001)return {valid:false,reason:'فاصله از گوشه یا طول دیوار کافی نیست.'};
 for(const el of others||[]){
  if(el.id===candidate.id)continue;
  const t=elementSpec(el);if(!t)continue;
  if(el.wall===candidate.wall&&Math.abs(el.u-candidate.u)<(s.width+t.width)/2+ROOM_ELEMENT_GAP-.001)return {valid:false,reason:'هم‌پوشانی با '+t.label};

 }
 return {valid:true,reason:''};
}
// Choose the nearest actually usable position on the touched wall, not an
// unrelated opposite wall. An initial element may adapt to the available space.
export function findRoomElementPlacement(plan,point,type,old=null,radius=.65){
 const kind=type==='window'?'win_std_2':type,spec=elementSpec(old||kind);
 if(!plan||!spec)return null;
 const hits=roomWalls(plan).map(w=>projectRoomWall(w,point)).filter(v=>v&&v.distance<=radius).sort((a,b)=>a.distance-b.distance);
 const hit=hits[0];if(!hit)return null;
 const occupied=plan.elements.filter(e=>e.id!==old?.id&&e.wall===hit.wall).map(e=>({left:e.u-elementSpec(e).width/2-ROOM_ELEMENT_GAP,right:e.u+elementSpec(e).width/2+ROOM_ELEMENT_GAP})).sort((a,b)=>a.left-b.left);
 let cursor=ROOM_EDGE_CLEARANCE;const spans=[];
 for(const e of occupied){if(e.left>cursor)spans.push([cursor,e.left]);cursor=Math.max(cursor,e.right);}
 if(cursor<hit.length-ROOM_EDGE_CLEARANCE)spans.push([cursor,hit.length-ROOM_EDGE_CLEARANCE]);
 const candidateFor=([a,b],allowShrink)=>{
  const fits=Math.floor((b-a+1e-7)*100)/100;
  const width=allowShrink?Math.min(spec.width,fits):spec.width;
  if(width<.3||width>fits+.001)return null;
  const lo=Math.ceil((a+width/2-1e-7)*100)/100,hi=Math.floor((b-width/2+1e-7)*100)/100;
  if(hi<lo)return null;
  const u=cm(clamp(hit.u,lo,hi)),candidate={id:old?.id||'pending',type:kind,wall:hit.wall,u,width};
  return canPlaceRoomElement(plan,candidate).valid?{...candidate,distance:Math.abs(u-hit.u)}:null;
 };
 // Prefer the requested width if it fits near the touch. Otherwise allow a
 // smaller initial item, but do not silently resize an item being moved.
 let choices=spans.map(span=>candidateFor(span,false)).filter(Boolean);
 if(!old){const smaller=spans.map(span=>candidateFor(span,true)).filter(Boolean);choices=choices.concat(smaller);}
 choices.sort((a,b)=>a.distance-b.distance||b.width-a.width);
 const match=choices[0];return match?{wall:match.wall,u:match.u,width:match.width,type:match.type}:null;
}
// Collinear vertices, including a corner cut that doubles back along the adjacent
// edge, collapse into one continuous contour; reject any non-adjacent touch.
function simplifyOutline(points){
 let v=points.map(p=>({x:cm(p.x),z:cm(p.z)}));let changed=true;
 while(changed&&v.length>=4){changed=false;for(let i=0;i<v.length;i++){const a=v[(i+v.length-1)%v.length],b=v[i],c=v[(i+1)%v.length];
  if(pointEq(a,b)||pointEq(b,c)||(Math.abs(a.x-b.x)<.005&&Math.abs(b.x-c.x)<.005)||(Math.abs(a.z-b.z)<.005&&Math.abs(b.z-c.z)<.005)){v.splice(i,1);changed=true;break;}}}
 return v;
}
function validOutline(points){
 if(!validPolygon(points)||points.length<4||points.length>40)return false;
 const area=points.reduce((a,p,i)=>{const q=points[(i+1)%points.length];return a+p.x*q.z-q.x*p.z;},0);
 if(area<=.3)return false;
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length];
  if(!onAxis(a,b)||Math.hypot(b.x-a.x,b.z-a.z)<.15)return false;
  for(let j=i+2;j<points.length;j++){if(i===0&&j===points.length-1)continue;const c=points[j],d=points[(j+1)%points.length];
   if(Math.max(Math.min(a.x,b.x),Math.min(c.x,d.x))<=Math.min(Math.max(a.x,b.x),Math.max(c.x,d.x))+.001&&Math.max(Math.min(a.z,b.z),Math.min(c.z,d.z))<=Math.min(Math.max(a.z,b.z),Math.max(c.z,d.z))+.001)return false;}
 }
 return true;
}
export function replaceRoomWall(plan,id,route){
 if(plan.structureMode!=='room'||!Array.isArray(route)||route.length<4)return null;
 const old=roomOutline(plan),i=old.findIndex(p=>p.id===id);if(i<0)return null;
 const a=old[i],b=old[(i+1)%old.length],oldWalls=roomWalls(plan,{includeHidden:true}),host=oldWalls.find(w=>w.id===id);
 if(!host)return null;
 const first=projectRoomWall(host,route[0]),last=projectRoomWall(host,route.at(-1));
 if(first.distance>.03||last.distance>.03||Math.abs(first.u-last.u)<.2)return null;
 let path=route.map(p=>({x:cm(p.x),z:cm(p.z)}));
 if(Math.hypot(path[0].x-a.x,path[0].z-a.z)>Math.hypot(path.at(-1).x-a.x,path.at(-1).z-a.z))path.reverse();
 if(path.some((p,j)=>j&&!onAxis(path[j-1],p)))return null;
 const rotated=old.slice(i).concat(old.slice(0,i));
 const points=simplifyOutline([a,...path,...rotated.slice(1)]);
 if(!validOutline(points))return null;
 // Keep unchanged IDs and re-anchor old features by their physical centre.
 const used=new Set();let serial=0;const existingIds=new Set(old.map(p=>p.id));
 const allocate=()=>{let id;do{id='edge-'+(++serial);}while(existingIds.has(id)||used.has(id));return id;};
 const outline=points.map((p,j)=>{
  const q=points[(j+1)%points.length];
  const same=oldWalls.find(w=>!used.has(w.id)&&((pointEq(p,{x:w.x1,z:w.z1})&&pointEq(q,{x:w.x2,z:w.z2}))||(pointEq(q,{x:w.x1,z:w.z1})&&pointEq(p,{x:w.x2,z:w.z2}))));
  const next=same?.id||allocate();used.add(next);return {...p,id:next};
 });
 const w=Math.max(plan.w,cm(Math.max(...outline.map(p=>Math.abs(p.x)))*2)),d=Math.max(plan.d,cm(Math.max(...outline.map(p=>Math.abs(p.z)))*2));
 const next={...plan,w,d,outline,hiddenWalls:(plan.hiddenWalls||[]).filter(id=>used.has(id)),elements:[]};
 for(const el of plan.elements){const p=wallAnchor(plan,el.wall,el.u);if(!p)return null;
  const candidates=roomWalls(next).map(w=>projectRoomWall(w,p)).filter(v=>v.distance<.015).sort((a,b)=>a.distance-b.distance);
  const match=candidates.map(v=>({...el,wall:v.wall,u:cm(v.u)})).find(v=>canPlaceRoomElement(next,v,next.elements).valid);
  if(!match)return null;next.elements.push(match);
 }
 return normalizeRoomPlan(next);
}
// Translate an actual orthogonal boundary edge without changing the other edges.
export function moveRoomWall(plan,id,delta){
 if(plan.structureMode!=='room'||!Number.isFinite(delta))return null;
 const old=roomOutline(plan),i=old.findIndex(p=>p.id===id);if(i<0)return null;
 const j=(i+1)%old.length,axis=Math.abs(old[i].x-old[j].x)<.005?'x':'z';
 const outline=old.map((p,k)=>k===i||k===j?{...p,[axis]:cm(p[axis]+delta)}:{...p});
 if(!validOutline(outline))return null;
 const w=Math.max(.5,cm(Math.max(...outline.map(p=>Math.abs(p.x)))*2)),d=Math.max(.5,cm(Math.max(...outline.map(p=>Math.abs(p.z)))*2));
 const next={...plan,w,d,outline,elements:[]};
 for(const el of plan.elements){
  const p=wallAnchor(plan,el.wall,el.u),host=roomWalls(next).find(v=>v.id===el.wall);
  if(!p||!host)return null;
  // Keep the opening centre along its wall, including the wall being moved.
  const match=projectRoomWall(host,p),candidate={...el,u:cm(match.u)};
  if(!canPlaceRoomElement(next,candidate,next.elements).valid)return null;
  next.elements.push(candidate);
 }
 return normalizeRoomPlan(next);
}
export function resizeRoomOpening(plan,id,edge,u){
 const el=plan.elements.find(e=>e.id===id);if(!el||!Number.isFinite(u))return null;
 const spec=elementSpec(el),fixed=el.u-edge*spec.width/2;
 const width=cm(edge*(u-fixed)),center=cm((u+fixed)/2);
 const candidate={...el,width,u:center};
 if(!canPlaceRoomElement(plan,candidate).valid)return null;
 return {...plan,elements:plan.elements.map(e=>e.id===id?candidate:e)};
}
export function normalizeRoomPlan(raw){
 if(!raw||typeof raw!=='object')return null;
 const w=cm(number(raw.w)),d=cm(number(raw.d));
 if(!Number.isFinite(w)||!Number.isFinite(d)||w<.5||d<.5||w>14||d>14)return null;
 const hiddenWalls=raw.hiddenWalls??[];
 if(!Array.isArray(hiddenWalls)||hiddenWalls.length>40||new Set(hiddenWalls).size!==hiddenWalls.length)return null;
 const tvChannel=['nature','fireplace','abstract'].includes(raw.tvChannel)?raw.tvChannel:'nature';
 const consoleFinish=['walnut','nero','lacquer'].includes(raw.consoleFinish)?raw.consoleFinish:'walnut';
 const clampLook=(value,fallback,lo,hi)=>Number.isFinite(Number(value))?Math.max(lo,Math.min(hi,Number(value))):fallback;
 const roomLook={
  daylight:clampLook(raw.roomLook?.daylight,1,.45,2.1),
  ibl:clampLook(raw.roomLook?.ibl,.42,0,1.5),
  plasterDetail:clampLook(raw.roomLook?.plasterDetail,1,0,2)
 };
 const structureMode=['room','floor','walls'].includes(raw.structureMode)?raw.structureMode:'room';
 const plan={version:1,w,d,elements:[],hiddenWalls:[...hiddenWalls],tvChannel,tvOn:raw.tvOn!==false,consoleFinish,roomLook,structureMode};
 const columns=raw.columns??[];if(!Array.isArray(columns)||columns.length>48||columns.some(c=>!c||typeof c.id!=='string'||c.id.length>90||!Number.isFinite(c.x)||!Number.isFinite(c.z)||Math.abs(c.x)>w/2-.1+.001||Math.abs(c.z)>d/2-.1+.001)||new Set(columns.map(c=>c.id)).size!==columns.length)return null;
 plan.columns=columns.map(c=>({id:c.id,x:cm(c.x),z:cm(c.z)}));
 const goodPoint=p=>p&&Number.isFinite(Number(p.x))&&Number.isFinite(Number(p.z))&&Math.abs(Number(p.x))<=w/2+.01&&Math.abs(Number(p.z))<=d/2+.01;
 if(raw.floorPolygon!==undefined){
  if(!Array.isArray(raw.floorPolygon)||raw.floorPolygon.length<3||raw.floorPolygon.length>40||!raw.floorPolygon.every(goodPoint))return null;
  const points=raw.floorPolygon.map(p=>({x:cm(p.x),z:cm(p.z)}));
  if(!validPolygon(points))return null;
  plan.floorPolygon=points;
 }
 if(raw.wallSegments!==undefined){
  if(!Array.isArray(raw.wallSegments)||raw.wallSegments.length>40||
   raw.wallSegments.some(v=>!v||!goodPoint({x:v.x1,z:v.z1})||!goodPoint({x:v.x2,z:v.z2})||Math.hypot(v.x2-v.x1,v.z2-v.z1)<=.1))return null;
  plan.wallSegments=raw.wallSegments.map((v,i)=>({id:'free-wall-'+i,x1:cm(v.x1),z1:cm(v.z1),x2:cm(v.x2),z2:cm(v.z2)}));
 }
 if(raw.outline!==undefined){
  if(!Array.isArray(raw.outline)||raw.outline.length>40||!raw.outline.every(p=>goodPoint(p)&&typeof p.id==='string'&&/^(north|south|east|west|edge-[0-9]+)$/.test(p.id)))return null;
  const points=raw.outline.map(p=>({x:cm(p.x),z:cm(p.z),id:p.id}));
  if(new Set(points.map(p=>p.id)).size!==points.length||!validOutline(points))return null;
  plan.outline=points;
 }
 if(hiddenWalls.some(id=>!roomWalls({...plan,structureMode:'room'},{includeHidden:true}).some(w=>w.id===id)))return null;
 if(!Array.isArray(raw.elements)||raw.elements.length>48)return null;
 for(const item of raw.elements){
  if(!item||typeof item.id!=='string'||item.id.length>90||!ROOM_SPECS[item.type])return null;
  const el={id:item.id,type:item.type,wall:item.wall,u:cm(number(item.u)),...(item.width!==undefined?{width:cm(number(item.width))}:{})};
  if(!Number.isFinite(elementSpec(el)?.width)||(item.width!==undefined&&!Number.isFinite(el.width))||!canPlaceRoomElement(structureMode==='floor'?{...plan,structureMode:'room'}:plan,el,plan.elements).valid)return null;
  plan.elements.push(el);
 }
 return plan;
}
export function sizedRoomPlan(plan,w,d){
 const next={...plan,w:cm(number(w)),d:cm(number(d)),elements:[]};
 if(!Number.isFinite(next.w)||!Number.isFinite(next.d)||next.w<.5||next.d<.5||next.w>14||next.d>14)return null;
 if(plan.outline)next.outline=plan.outline.map(p=>({...p,x:cm(p.x*next.w/plan.w),z:cm(p.z*next.d/plan.d)}));
 for(const item of plan.elements){
  const previous=wallLength(plan,item.wall),current=wallLength(next,item.wall);
  const el={...item,u:plan.outline&&previous?cm(item.u*current/previous):item.u};
  if(!canPlaceRoomElement(next,el,next.elements).valid)return null;
  next.elements.push(el);
 }
 return normalizeRoomPlan(next);
}

export function roomPlanToArchitecture(plan,previous={}){
 const floor=plan.structureMode==='walls'?[]:
  plan.structureMode==='floor'&&plan.floorPolygon?.length>=3?plan.floorPolygon.map(p=>({...p})):
  roomOutline(plan).map(({x,z})=>({x,z}));
 const walls=roomWalls(plan).map(w=>({...w,id:'room-'+w.id,height:3,thickness:.24}));
 const windows=[],features=[];
 for(const el of plan.elements){
  const host=roomWalls(plan).find(w=>w.id===el.wall);if(!host)continue;const s=elementSpec(el),normal=host.normal;
  if(el.type==='tv'){features.push({id:el.id,kind:'tv',wall:el.wall,u:el.u,width:s.width,normal});continue;}
  windows.push({id:el.id,hostId:'room-'+el.wall,along:el.u,width:s.width,
   height:s.height,sill:s.sill,kind:s.kind,wall:el.wall,normal});
 }
 return {floor,walls,windows,features,columns:structuredClone(plan.columns||[]),structureMode:plan.structureMode||'room',customOutline:!!plan.outline,designedRoom:true,roomLook:plan.roomLook||{daylight:1,ibl:.42,plasterDetail:1},tvSettings:{channel:plan.tvChannel||'nature',on:plan.tvOn!==false,consoleFinish:plan.consoleFinish||'walnut'},
  floorMaterial:previous.designedRoom?(previous.floorMaterial||'parquet-oak'):'parquet-oak',
  wallMaterial:previous.designedRoom?(previous.wallMaterial||'gemini-wall-warm'):'gemini-wall-warm'};
}

// Exact rotated-rectangle bounds of existing furniture in a designed room.
// Parts are footprints in Studio root coordinates. Moving chairs keep their offset
// relative to the table, so the ENTIRE linked group remains within the walls.
export function constrainFurnitureToRoom(plan,parts,target,margin=.10){
 if(!plan||!Array.isArray(parts)||!parts.length)return target;
 const anchor=parts[0];if(!anchor)return null;
 let xMin=-Infinity,xMax=Infinity,zMin=-Infinity,zMax=Infinity;
 for(const part of parts){
  if(![part.x,part.z,part.hx,part.hz,part.angle].every(Number.isFinite))return null;
  const c=Math.abs(Math.cos(part.angle)),ss=Math.abs(Math.sin(part.angle));
  const radiusX=part.hx*c+part.hz*ss,radiusZ=part.hx*ss+part.hz*c;
  const offsetX=part.x-anchor.x,offsetZ=part.z-anchor.z;
  xMin=Math.max(xMin,-plan.w/2+margin+radiusX-offsetX);
  xMax=Math.min(xMax,plan.w/2-margin-radiusX-offsetX);
  zMin=Math.max(zMin,-plan.d/2+margin+radiusZ-offsetZ);
  zMax=Math.min(zMax,plan.d/2-margin-radiusZ-offsetZ);
 }
 if(xMin>xMax||zMin>zMax)return null;
 return {x:clamp(target.x,xMin,xMax),z:clamp(target.z,zMin,zMax)};
}

// Invisible, metre-based SAT footprints for solid walls; these shapes never
// enter THREE.Scene and thus cannot create shadows, AO, depth or reflections.
// Open doors and kitchen openings have no floor-height barrier. Glass windows
// remain walls to floor-standing furniture, even if their glass is transparent.
export function roomWallCollisionFootprints(plan,{thickness=.24}={}){
 if(!plan||!Number.isFinite(plan.w)||!Number.isFinite(plan.d))return [];
 const columns=(plan.columns||[]).map(c=>({x:c.x,z:c.z,angle:0,hx:.1,hz:.1,kind:'column',height:3}));
 if(plan.structureMode==='floor')return columns;
 const colliders=[...columns];
 for(const wall of roomWalls(plan)){
  const dx=wall.x2-wall.x1,dz=wall.z2-wall.z1,length=Math.hypot(dx,dz),angle=Math.atan2(dz,dx);
  if(length<.01)continue;
  const gaps=(plan.elements||[]).filter(el=>el.wall===wall.id&&['door','kitchen','hallway'].includes(el.type))
   .map(el=>{const width=elementSpec(el).width;return [el.u-width/2,el.u+width/2]}).sort((a,b)=>a[0]-b[0]);
  let begin=0;const segments=[];for(const [left,right] of gaps){if(left>begin+.025)segments.push([begin,left]);begin=Math.max(begin,right);}if(begin<length-.025)segments.push([begin,length]);
  for(const [a,b] of segments){const u=(a+b)/2;colliders.push({x:wall.x1+dx*u/length,z:wall.z1+dz*u/length,angle,hx:(b-a)/2,hz:thickness/2,wall:wall.id,kind:'wall',height:3,visible:false});}
 }

 return colliders;
}
