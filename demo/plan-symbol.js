import {Box3,Matrix4,Vector3} from './vendor/three.module.js';
import {surfaces} from './selection.js?v=20261217pick1';

// Local +X is screen right, +Z is down. Neither world yaw nor an AR anchor
// enters the cached symbol. The SVG group applies the pose exactly once.
const cache=new Map(),byItem=new WeakMap();
export function visualPlanBounds(item,parts=surfaces(item)){
 item.updateWorldMatrix(true,true);
 const inverse=new Matrix4().copy(item.matrixWorld).invert(),box=new Box3();
 for(const part of parts){
  const g=part.geometry;if(!g?.attributes?.position)continue;
  if(!g.boundingBox)g.computeBoundingBox();
  if(g.boundingBox&&!g.boundingBox.isEmpty())box.union(g.boundingBox.clone().applyMatrix4(new Matrix4().multiplyMatrices(inverse,part.matrixWorld)));
 }
 if(box.isEmpty())return null;
 const w=box.max.x-box.min.x,d=box.max.z-box.min.z;
 if(!Number.isFinite(w+d)||w<=0||d<=0)return null;
 return {w,d,cx:(box.min.x+box.max.x)/2,cz:(box.min.z+box.max.z)/2};
}
export function* projectPlan(item,size,parts=surfaces(item),bounds=null){
 const w=bounds?.w??size[0],d=bounds?.d??size[2],cx=bounds?.cx??0,cz=bounds?.cz??0,scale=128/Math.max(w,d);
 const nx=Math.max(2,Math.round(w*scale)),nz=Math.max(2,Math.round(d*scale));
 const height=new Float32Array(nx*nz).fill(-Infinity);
 const a=new Vector3(),b=new Vector3(),c=new Vector3();
 item.updateWorldMatrix(true,true);
 const inverse=new Matrix4().copy(item.matrixWorld).invert();
 for(const part of parts){
  const g=part.geometry,attr=g.attributes.position,idx=g.index;
  if(!attr)continue;
  const local=new Matrix4().multiplyMatrices(inverse,part.matrixWorld);
  function read(v,i){
   v.fromBufferAttribute(attr,idx?idx.getX(i):i).applyMatrix4(local);
   v.x=((v.x-cx)/w+.5)*nx-.5;v.z=((v.z-cz)/d+.5)*nz-.5;
  }
  const end=Math.min(idx?.count??attr.count,g.drawRange.start+g.drawRange.count);
  for(let i=g.drawRange.start;i+2<end;i+=3){
   if(i%12288===0)yield;
   read(a,i);read(b,i+1);read(c,i+2);
   const bx=b.x-a.x,bz=b.z-a.z,cx=c.x-a.x,cz=c.z-a.z,det=bx*cz-cx*bz;
   if(Math.abs(det)<1e-9)continue;
   const left=Math.max(0,Math.ceil(Math.min(a.x,b.x,c.x))),right=Math.min(nx-1,Math.max(a.x,b.x,c.x));
   const top=Math.max(0,Math.ceil(Math.min(a.z,b.z,c.z))),bottom=Math.min(nz-1,Math.max(a.z,b.z,c.z));
   for(let z=top;z<=bottom;z++)for(let x=left;x<=right;x++){
    const u=((x-a.x)*cz-(z-a.z)*cx)/det,v=((z-a.z)*bx-(x-a.x)*bz)/det;
    if(u< -1e-6||v< -1e-6||u+v>1.000001)continue;
    const k=z*nx+x;
    height[k]=Math.max(height[k],a.y+u*(b.y-a.y)+v*(c.y-a.y));
   }
  }
 }
 let low=Infinity,high=-Infinity;
 for(const y of height)if(Number.isFinite(y)){low=Math.min(low,y);high=Math.max(high,y);}
 if(high<low)return null;
 const bands=new Uint8Array(height.length);
 const range=high-low;
 for(let k=0;k<height.length;k++){
  const y=height[k];if(!Number.isFinite(y))continue;
  const edge=k<nx||k>=height.length-nx||k%nx===0||k%nx===nx-1||
   [k-1,k+1,k-nx,k+nx].some(j=>y-height[j]>Math.max(.035,range*.13));
  bands[k]=edge?4:range<.06?1:1+Math.round((y-low)/range*2);
 }
 return {nx,nz,bands};
}
function graphic(plan,colors){
 const {nx,nz,bands}=plan,canvas=document.createElement('canvas');
 canvas.width=nx;canvas.height=nz;
 const ctx=canvas.getContext('2d'),image=ctx.createImageData(nx,nz);
 for(let i=0;i<bands.length;i++)if(bands[i]){
  const color=colors[bands[i]-1];
  image.data.set([color>>16,(color>>8)&255,color&255,255],4*i);
 }
 ctx.putImageData(image,0,0);return canvas.toDataURL();
}
const idle=fn=>globalThis.requestIdleCallback?requestIdleCallback(fn,{timeout:200}):setTimeout(fn,16);
const jobs=[];
function work(){
 const start=performance.now();
 do{
  const job=jobs[0];
  let step;
  try{step=job.generator.next();}catch{step={done:true};}
  if(step.done){
   jobs.shift();
   if(step.value){
    Object.assign(job.symbol,step.value);
    try{job.symbol.url=graphic(job.symbol,job.colors);}catch{ /* retain the vector fallback */ }
   }
   job.ready();
  }
 }while(jobs.length&&performance.now()-start<5);
 if(jobs.length)idle(work);
}
export function planKind(index,name='',category=''){
 if([7,31].includes(index)||category==='rugs'||/فرش|rug/i.test(name))return 'rug';
 if([2,9,10,12,13,25,26,27].includes(index)||category==='low-tables'||/میز|عسلی|جلو.?مبل|table|desk/i.test(name))return 'table';
 if([0,1,3,11,22,23,24,32,1000].includes(index)||category==='seating'||/مبل|کاناپه|صندلی|sofa|chair/i.test(name))return 'seat';
 if(index===8||/تخت|bed/i.test(name))return 'bed';
 return 'other';
}
export function symbolFor(mesh,kind,ready){
 const data=mesh.userData;
 if(data.imported&&!data.modelLoaded||typeof document==='undefined')return null;
 const parts=surfaces(mesh);if(!parts.length)return null;
 const size=data.product.size,key=[data.index,data.assetSource||'',...size,data.seats,data.cushionPreset,kind,
  ...parts.map(p=>p.geometry.uuid)].join('|');
 const existing=byItem.get(mesh);if(existing?.key===key)return existing.symbol;
 const bounds=visualPlanBounds(mesh,parts);
 let symbol=cache.get(key);
 if(!symbol){
  symbol={bounds};cache.set(key,symbol);
  if(cache.size>96)cache.delete(cache.keys().next().value);
  const colors=kind==='table'?[0xdba875,0xc89261,0xb77f52,0x694932]:
   kind==='rug'?[0xeee3d2,0xeadcc6,0xdbccb3,0xb29c82]:[0xd4e2de,0x9cbbb2,0x658b82,0x274e49];
  jobs.push({generator:projectPlan(mesh,size,parts,bounds),symbol,colors,ready});
  if(jobs.length===1)idle(work);
 }
 byItem.set(mesh,{key,symbol});return symbol;
}
// Placement uses the actual visible footprint, scaled only once; rotation moves
// any off-centre geometry with the object rather than cropping or stretching it.
export function planFootprint(mesh,symbol,k,angle,pos){
 const [w,,d]=mesh.userData.product.size,b=symbol?.bounds;
 if(!b)return {x:pos.x,z:pos.z,w:w*k,d:d*k};
 const sx=Math.abs(mesh.scale?.x??1),sz=Math.abs(mesh.scale?.z??1);
 const ox=b.cx*sx*k,oz=b.cz*sz*k,c=Math.cos(angle),s=Math.sin(angle);
 return {x:pos.x+ox*c+oz*s,z:pos.z-ox*s+oz*c,w:b.w*sx*k,d:b.d*sz*k};
}
export function planHit({x,z,w,d,angle,symbol,round},p){
 const c=Math.cos(angle),s=Math.sin(angle);
 const u=((p.x-x)*c-(p.z-z)*s)/w+.5,v=((p.x-x)*s+(p.z-z)*c)/d+.5;
 if(u<0||v<0||u>=1||v>=1)return false;
 if(!symbol?.bands)return !round||Math.hypot(u-.5,v-.5)<=.5;
 return !!symbol.bands[Math.floor(v*symbol.nz)*symbol.nx+Math.floor(u*symbol.nx)];
}
export function planShape({kind,w,d,index,seats,round,symbol},selected=false){
 const fill=kind==='rug'?'#eee3d2':kind==='table'?'#dba875':'#d4e2de';
 if(symbol?.url){
  const divisions=index===0?seats:0;
  let seams='';
  for(let i=1;i<divisions;i++){
   const x=w*(i/divisions-.5)*.89;
   seams+='<path d="M'+x+' '+(-d*.28)+'v'+d*.74+'" stroke="#43655e" opacity=".72" stroke-width="1.5"/>';
  }
  return '<image href="'+symbol.url+'" x="'+(-w/2)+'" y="'+(-d/2)+'" width="'+w+'" height="'+d+'" preserveAspectRatio="none"'+(selected?' filter="url(#plan-focus)"':'')+'/>'+seams;
 }
 const stroke=selected?'#00735e':kind==='table'?'#765032':'#43655e';
 let svg='<g transform="scale('+w/100+' '+d/100+')" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+(selected?4:1.6)+'">';
 if(round)svg+='<ellipse rx="49" ry="49"/>';
 else svg+='<rect x="-49" y="-49" width="98" height="98" rx="'+(kind==='seat'?12:4)+'"/>';
 if(kind==='seat'||kind==='bed'){
  svg+='<rect x="-46" y="-47" width="92" height="22" rx="8" fill="#658b82"/>';
  if(kind==='seat'&&index!==11)svg+='<path d="M-42 -25V42M42 -25V42" stroke-width="11" stroke-linecap="round"/>';
  const n=kind==='bed'?2:index===22?3:index===23?2:Math.min(5,Math.max(1,seats||Math.round(w/d)));
  for(let i=0;i<n;i++)svg+='<rect x="'+(-35+i*70/n)+'" y="-21" width="'+(70/n-1)+'" height="'+(kind==='bed'?23:63)+'" rx="5"/>';
 }else if(kind==='table'||kind==='rug')svg+=round?'<ellipse rx="42" ry="42" fill="none"/>':'<rect x="-43" y="-43" width="86" height="86" rx="3" fill="none"/>';
 return svg+'</g>';
}
