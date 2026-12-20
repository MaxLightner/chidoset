// Full-screen room editor built on Chido's existing Studio and live furniture scene.
// The 2D canvas only edits spatial/architecture data. No second 3D engine.
import * as THREE from './vendor/three.module.js';
import {ROOM_SPECS,defaultRoomPlan,canPlaceRoomElement,sizedRoomPlan,wallLength,wallAnchor} from './room-plan.js?v=20261211showroom2';
import {planKind,planShape,planHit,symbolFor,planFootprint} from './plan-symbol.js?v=20261217pick3';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const num=n=>Number(n).toFixed(2);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const len=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
export class LiveMiniMap{
 constructor(panel,getStudio,options={}){
  this.panel=panel;this.getStudio=getStudio;this.options=options;this.svg=panel.querySelector('#arMiniSvg');
  this.expanded=false;this.tool='select';this.selectedArch=null;this.selectedWall=null;
  this.zoom=1;this.panX=0;this.panZ=0;this.viewport=null;this.viewportLock=null;
  this.pointers=new Map();this.gesture=null;this.undoStack=[];this.redoStack=[];this.historyOwner=null;
  this.angleInput=panel.querySelector('[data-map-angle]');
  this.drawingPoints=[];
  panel.querySelector('[data-plan-finish-drawing]').onclick=()=>this.finishDrawing();
  // The compact map is the launch action, not a second independently managed view.
  // Route ALL openings through the same safe room editor entrypoint as the AR menu.
  panel.querySelector('[data-map-expand]').onclick=event=>{
   event?.preventDefault?.();event?.stopPropagation?.();
   if(this.expanded){this.setExpanded(false);return;}
   if(this.options.onOpen)this.options.onOpen();
   else this.setExpanded(true);
  };
  panel.addEventListener('click',event=>{
   if(this.expanded||event.target.closest('button,input,select,[data-map-expand]'))return;
   if(this.options.onOpen)this.options.onOpen();else this.setExpanded(true);
  });
  panel.querySelector('[data-map-add]').onclick=()=>this.options.onAdd?.();
  panel.querySelector('[data-map-remove]').onclick=()=>this.removeSelected();
  panel.querySelector('[data-map-left]').onclick=()=>{const studio=getStudio();if(studio?.selected)studio.rotate(studio.selected.rotation.y*180/Math.PI-45);};
  panel.querySelector('[data-map-right]').onclick=()=>{const studio=getStudio();if(studio?.selected)studio.rotate(studio.selected.rotation.y*180/Math.PI+45);};
  this.angleInput.oninput=()=>{const studio=getStudio();if(!studio?.selected)return;const next=Number(this.angleInput.value);if(Number.isFinite(next))studio.rotate(next);};
  panel.querySelectorAll('[data-room-mode]').forEach(button=>button.onclick=()=>{
   const studio=this.getStudio();if(!studio)return;
   if(studio.architecture?.data?.scanProjection)return;
   const current=studio.roomPlan||defaultRoomPlan();
   const next={...current,structureMode:button.dataset.roomMode};
   if(studio.setRoomPlan(next)){
    this.drawingPoints=[];
    this.tool=button.dataset.roomMode==='floor'?'draw-floor':button.dataset.roomMode==='walls'?'draw-wall':'select';
    this.syncRoomFields();this.updateTools();this.render();
    if(this.tool!=='select')this.options.onToast?.(this.tool==='draw-floor'?'رأس‌های کف را روی پلان لمس کن و «اتمام ترسیم» را بزن.':'نقطه‌های دیوار را به ترتیب لمس کن و «اتمام ترسیم» را بزن.');
   }
  });
  this.numberPad=panel.querySelector('#roomNumberPad');
  this.numberTarget=null;this.numberReplace=true;
  for(const input of panel.querySelectorAll('[data-room-width],[data-room-depth],[data-room-height]')){
   input.addEventListener('click',()=>this.openNumberPad(input));
   input.addEventListener('focus',()=>this.openNumberPad(input));
  }
  this.numberPad?.querySelectorAll('[data-room-num]').forEach(button=>button.addEventListener('click',()=>{
   if(!this.numberTarget)return;
   const input=this.numberTarget,key=button.dataset.roomNum;
   if(key==='ثبت'){
    const value=Number(input.value);
    const scanned=!!this.getStudio()?.architecture?.data?.scanProjection;
    if(!Number.isFinite(value)||value<(scanned ? .1 : 3.5)||value>(scanned?30:14)){this.options.onToast?.(scanned?'ابعاد بین ۰٫۱ تا ۳۰ متر باشد.':'ابعاد بین ۳٫۵ تا ۱۴ متر باشد.');return;}
    this.numberPad.hidden=true;this.numberTarget=null;this.applyDimensions();return;
   }
   if(key==='پاک'){input.value='';this.numberReplace=false;}
   else if(key==='⌫'){input.value=input.value.slice(0,-1);this.numberReplace=false;}
   else{
    if(this.numberReplace){input.value='';this.numberReplace=false;}
    if(key!=='.'||!input.value.includes('.'))input.value+=key;
   }
   this.numberPad.querySelector('.room-number-preview').textContent=input.value||'۰';
  }));
  panel.querySelector('[data-plan-create]').onclick=()=>this.applyDimensions();
  const toolSelect=panel.querySelector('[data-plan-tool-select]');
  if(toolSelect)toolSelect.onchange=()=>{this.tool=toolSelect.value;this.selectedArch=null;this.selectedWall=null;this.updateTools();};
  panel.querySelectorAll('[data-plan-tool]').forEach(btn=>btn.onclick=()=>{
   if(this.getStudio()?.architecture?.data?.scanProjection&&btn.dataset.planTool!=='select')return;
   this.tool=this.tool===btn.dataset.planTool?'select':btn.dataset.planTool;
   this.selectedArch=null;this.selectedWall=null;this.updateTools();
  });
  panel.querySelector('[data-plan-add]').onclick=()=>this.options.onAdd?.();
  panel.querySelector('[data-plan-undo]').onclick=()=>this.historyStep(false);
  panel.querySelector('[data-plan-redo]').onclick=()=>this.historyStep(true);
  panel.addEventListener('click',e=>{if(e.target.closest('[data-room-mode],[data-plan-create],[data-plan-delete],[data-plan-floor],[data-plan-wall],[data-map-remove],[data-plan-finish-drawing]'))this.checkpoint();},true);
  panel.querySelector('[data-plan-delete]').onclick=()=>this.removeSelected();
  panel.querySelector('[data-plan-zoom-in]').onclick=()=>this.zoomBy(1.25);
  panel.querySelector('[data-plan-zoom-out]').onclick=()=>this.zoomBy(.8);
  panel.querySelector('[data-plan-fit]').onclick=()=>this.fit();
  panel.querySelector('[data-plan-3d]').onclick=()=>this.options.on3D?.();
  panel.querySelector('[data-plan-start-ar]').onclick=()=>this.options.onStartAR?.();
  panel.querySelector('[data-plan-floor]').onclick=()=>this.options.onFloor?.();
  panel.querySelector('[data-plan-wall]').onclick=()=>this.options.onWall?.();
  panel.querySelector('[data-plan-templates]').onclick=()=>this.options.onTemplates?.();
  this.svg.addEventListener('pointerdown',e=>this.start(e));
  this.svg.addEventListener('pointermove',e=>this.move(e));
  for(const kind of ['pointerup','pointercancel','lostpointercapture'])
   this.svg.addEventListener(kind,e=>this.end(e));
  this.svg.addEventListener('wheel',e=>{
   if(!this.expanded)return;e.preventDefault();
   this.zoomBy(e.deltaY<0?1.15:1/1.15);
  },{passive:false});
  panel.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&this.expanded){e.preventDefault();this.setExpanded(false);}
   if((e.key==='Delete'||e.key==='Backspace')&&this.expanded&&e.target.tagName!=='INPUT'){e.preventDefault();this.removeSelected();}
  });
 }
 checkpoint(){const s=this.getStudio();if(!s?.exportState||!this.expanded)return;const state=s.exportState();if(this.historyOwner!==s){this.historyOwner=s;this.undoStack=[];this.redoStack=[];}const key=JSON.stringify(state);if(this.undoStack.at(-1)?.key===key)return;this.undoStack.push({state,key});if(this.undoStack.length>24)this.undoStack.shift();this.redoStack=[];this.updateHistoryButtons();}
 updateHistoryButtons(){this.panel.querySelector('[data-plan-undo]').disabled=!this.undoStack.length;this.panel.querySelector('[data-plan-redo]').disabled=!this.redoStack.length;}
 historyStep(redo){const s=this.getStudio();if(!s)return;const from=redo?this.redoStack:this.undoStack,to=redo?this.undoStack:this.redoStack;let next=from.pop();const state=s.exportState(),key=JSON.stringify(state);while(next&&next.key===key)next=from.pop();if(!next){this.updateHistoryButtons();return;}to.push({state,key});const pendingPlacement=s.roomPendingPlacement;s.clear();s.restoreState(next.state,{roomPendingPlacement:pendingPlacement});s.flushRoomGeometry();this.selectedArch=null;this.selectedWall=null;this.syncRoomFields();this.render();this.updateHistoryButtons();}
 updateTools(){
  const finish=this.panel.querySelector('[data-plan-finish-drawing]');
  finish.hidden=!['draw-floor','draw-wall'].includes(this.tool);
  finish.textContent=this.tool==='draw-floor'?'✓ اتمام کف':'✓ اتمام دیوار';
  this.panel.querySelectorAll('[data-plan-tool]').forEach(b=>b.classList.toggle('active',b.dataset.planTool===this.tool));
  const menu=this.panel.querySelector('[data-plan-tool-select]');if(menu)menu.value=this.tool;
 }
 finishDrawing(){
  const studio=this.getStudio(),points=this.drawingPoints;
  if(!studio||!['draw-floor','draw-wall'].includes(this.tool))return;
  if(this.tool==='draw-floor'&&points.length<3){this.options.onToast?.('برای کف حداقل سه رأس لازم است.');return;}
  if(this.tool==='draw-wall'&&points.length<2){this.options.onToast?.('برای دیوار حداقل دو نقطه لازم است.');return;}
  const plan=studio.roomPlan||defaultRoomPlan();
  const next=this.tool==='draw-floor'
   ?{...plan,structureMode:'floor',floorPolygon:points.map(p=>({...p}))}
   :{...plan,structureMode:'walls',wallSegments:[
     ...(plan.wallSegments||[]),...points.slice(1).map((p,i)=>({x1:points[i].x,z1:points[i].z,x2:p.x,z2:p.z}))
    ]};
  if(!studio.setRoomPlan(next)){this.options.onToast?.('هندسه ترسیم‌شده معتبر نیست.');return;}
  this.drawingPoints=[];this.tool='select';this.updateTools();this.render();
  this.options.onToast?.('ترسیم ثبت شد و در نمای سه‌بعدی هم قابل نمایش است.');
 }
 syncRoomFields(){
  const s=this.getStudio(),p=s?.roomPlan;
  const scan=!p&&s?.architecture?.data?.scanProjection;
  this.panel.classList.toggle('scanned-plan',!!scan);
  this.panel.querySelector('[data-scan-height-field]').hidden=!scan;
  for(const b of this.panel.querySelectorAll('[data-room-mode],[data-plan-tool]:not([data-plan-tool="select"]),[data-plan-delete]'))b.disabled=!!scan;
  if(scan){this.tool='select';this.panel.querySelector('[data-room-width]').value=num(scan.width);this.panel.querySelector('[data-room-depth]').value=num(scan.depth);this.panel.querySelector('[data-room-height]').value=num(scan.height);this.updateTools();}
  if(p){
   this.panel.querySelectorAll('[data-room-mode]').forEach(b=>b.classList.toggle('active',b.dataset.roomMode===(p.structureMode||'room')));
   this.panel.querySelector('[data-room-width]').value=num(p.w);
   this.panel.querySelector('[data-room-depth]').value=num(p.d);
  }
  const models=this.options.getProducts?.()||[];
  const select=this.panel.querySelector('[data-plan-model]');
  if(select&&models.length){
   const previous=select.value;
   select.innerHTML=models.map(({index,name})=>'<option value="'+index+'">'+esc(name)+'</option>').join('');
   if(models.some(item=>String(item.index)===previous))select.value=previous;
  }
 }
 openNumberPad(input){
  if(!this.numberPad)return;
  this.numberTarget=input;this.numberReplace=true;
  this.numberPad.hidden=false;
  this.numberPad.querySelector('.room-number-preview').textContent=input.value;
  input.blur();
 }
 setExpanded(value){
  this.expanded=!!value;
  this.panel.closest('#overlay')?.classList.toggle('cad-active',this.expanded);
  this.panel.classList.toggle('expanded',this.expanded);
  this.panel.querySelector('[data-map-expand]').textContent=this.expanded?'×':'2D';
  this.panel.querySelector('[data-map-expand]').setAttribute('aria-label',this.expanded?'بستن پلان':'باز کردن پلان');
  const wasExpanded=this.pointers.size>=0&&this._previousExpanded===true;
  this._previousExpanded=this.expanded;
  this.pointers.clear();this.gesture=null;
  if(!this.expanded&&this.numberPad)this.numberPad.hidden=true;
  if(this.expanded){if(this.historyOwner!==this.getStudio()){this.historyOwner=this.getStudio();this.undoStack=[];this.redoStack=[];}this.updateHistoryButtons();this.syncRoomFields();this.updateTools();this.fit();}
  else{this.render();if(wasExpanded&&this.options.onClose)this.options.onClose();}
 }
 collapse(){this.setExpanded(false);}
 fit(){this.zoom=1;this.panX=0;this.panZ=0;this.viewportLock=null;this.render();}
 zoomBy(factor){
  const before=this.zoom;this.zoom=clamp(this.zoom*factor,.55,7);
  if(this.viewportLock){
   const v=this.viewportLock,scale=this.zoom/Math.max(.001,before);
   const width=v.width/scale,height=v.height/scale;
   this.viewportLock={left:v.left+(v.width-width)/2,top:v.top+(v.height-height)/2,width,height};
  }
  this.render();
 }
 applyDimensions(){
  const s=this.getStudio();if(!s)return;
  
  const w=Number(this.panel.querySelector('[data-room-width]').value);
  const d=Number(this.panel.querySelector('[data-room-depth]').value);
  if(!s.roomPlan&&s.architecture?.data?.scanProjection){
   const h=Number(this.panel.querySelector('[data-room-height]').value);
   if(!s.resizeProjectedRoom(w,d,h)){this.options.onToast?.('ابعاد معتبر نیست.');this.syncRoomFields();return;}
   this.syncRoomFields();this.fit();this.options.onToast?.('ابعاد اتاق اسکن‌شده اصلاح شد.');return;
  }
  const next=s.roomPlan?sizedRoomPlan(s.roomPlan,w,d):sizedRoomPlan(defaultRoomPlan(),w,d);
  if(!next||!s.setRoomPlan(next)){this.options.onToast?.('ابعاد معتبر نیست یا پنجره‌ها و درها در ابعاد جدید جا نمی‌شوند.');this.syncRoomFields();return;}
  this.syncRoomFields();this.fit();
  this.options.onToast?.('ابعاد اتاق اعمال شد: '+num(next.w)+' × '+num(next.d)+' متر');
 }
 closestWall(point,plan,type=this.tool){
  const walls=[
   {wall:'north',distance:Math.abs(point.z+plan.d/2),u:point.x+plan.w/2},
   {wall:'south',distance:Math.abs(point.z-plan.d/2),u:point.x+plan.w/2},
   {wall:'west',distance:Math.abs(point.x+plan.w/2),u:point.z+plan.d/2},
   {wall:'east',distance:Math.abs(point.x-plan.w/2),u:point.z+plan.d/2}
  ].sort((a,b)=>a.distance-b.distance);
  const win=walls[0];
  if(win.distance>.8)return null;
  const spec=ROOM_SPECS[type]||ROOM_SPECS.tv;
  win.u=clamp(Math.round(win.u*10)/10,spec.width/2+.18,wallLength(plan,win.wall)-spec.width/2-.18);
  return win;
 }
 roomElementAt(point,plan){
  if(!plan)return null;
  // Larger touch zone around an opening. This wins over both wall resize and pan.
  let closest=null,min=Infinity;
  for(const el of plan.elements){
   const anchor=wallAnchor(plan,el.wall,el.u),spec=ROOM_SPECS[el.type];if(!spec)continue;
   const vertical=el.wall==='east'||el.wall==='west';
   const across=vertical?Math.abs(point.x-anchor.x):Math.abs(point.z-anchor.z);
   const along=vertical?Math.abs(point.z-anchor.z):Math.abs(point.x-anchor.x);
   if(across>.46||along>spec.width/2+.20)continue;
   const score=across+Math.max(0,along-spec.width/2)*2;
   if(score<min){closest=el;min=score;}
  }
  return closest;
 }
 nearRoomEdge(point,plan){
  if(!plan)return false;
  const d=.72,hw=plan.w/2,hd=plan.d/2;
  if(Math.abs(point.x)>hw+d||Math.abs(point.z)>hd+d)return false;
  return Math.min(Math.abs(Math.abs(point.x)-hw),Math.abs(Math.abs(point.z)-hd))<d;
 }
 nearWall(point,plan){
  if(!plan)return null;
  const delta=.20;
  const edges=[['west',Math.abs(point.x+plan.w/2)],['east',Math.abs(point.x-plan.w/2)],['north',Math.abs(point.z+plan.d/2)],['south',Math.abs(point.z-plan.d/2)]];
  const nearby=edges.filter(([,d])=>d<=delta).map(([name])=>name);
  if(!nearby.length)return null;
  if(nearby.length>1)return 'corner-'+nearby.sort().join('-');
  const wall=nearby[0];
  if(['west','east'].includes(wall)&&Math.abs(point.z)>plan.d/2+delta)return null;
  if(['north','south'].includes(wall)&&Math.abs(point.x)>plan.w/2+delta)return null;
  return wall;
 }
 point(event){
  const matrix=this.svg.getScreenCTM();if(!matrix)return null;
  const p=this.svg.createSVGPoint();p.x=event.clientX;p.y=event.clientY;
  const q=p.matrixTransform(matrix.inverse());return {x:q.x/100,z:q.y/100};
 }
 addFurniture(){
  const s=this.getStudio();if(!s||s.items.length>=24){this.options.onToast?.('حداکثر ۲۴ آبجکت قابل افزودن است.');return;}
  const index=Number(this.panel.querySelector('[data-plan-model]').value);
  if(!Number.isInteger(index)||!this.options.getProducts?.().some(p=>p.index===index))return;
  const previous=s.selected;
  try{
   const mesh=s.add(index,new THREE.Vector3(0,0,0));
   if(!s.tryPlaceNew(mesh,previous,3))return;
   s.select(mesh);s.changed();this.tool='select';this.updateTools();this.render();
  }catch(e){this.options.onToast?.('افزودن مدل ممکن نشد: '+(e.message||e));}
 }
 removeSelected(){
  const s=this.getStudio();if(!s)return;
  if(this.selectedArch&&s.roomPlan){
   const plan={...s.roomPlan,elements:s.roomPlan.elements.filter(e=>e.id!==this.selectedArch),columns:(s.roomPlan.columns||[]).filter(e=>e.id!==this.selectedArch)};
   s.setRoomPlan(plan);this.selectedArch=null;this.render();return;
  }
  if(this.selectedWall&&s.roomPlan){
   const wall=this.selectedWall;
   if(!['north','south','west','east'].includes(wall)){this.options.onToast?.('برای حذف، روی خود دیوار بزن نه گوشه.');return;}
   const next=new Set(s.roomPlan.hiddenWalls||[]);
   if(!next.has(wall)&&s.roomPlan.elements.some(el=>el.wall===wall)){
    this.options.onToast?.('ابتدا درها و پنجره‌های این دیوار را حذف کن.');return;
   }
   if(next.has(wall))next.delete(wall);else next.add(wall);
   s.setRoomPlan({...s.roomPlan,hiddenWalls:[...next]});this.render();return;
  }
  if(s.selected){s.remove();this.render();}
 }
 turn(delta){
  const s=this.getStudio();if(s?.selected)s.rotate((s.selected.rotation.y*180/Math.PI)+delta);
 }
 start(e){
  if(!this.expanded){
   e.preventDefault();e.stopPropagation();
   if(this.options.onOpen)this.options.onOpen();else this.setExpanded(true);
   return;
  }
  e.preventDefault();e.stopPropagation();
  this.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  try{this.svg.setPointerCapture(e.pointerId);}catch{}
  if(this.pointers.size===2){
   const [a,b]=[...this.pointers.values()];
   const angle=Math.atan2(b.y-a.y,b.x-a.x),distance=len(a,b);
   const s=this.getStudio();
   if(s?.selected&&this.gesture?.type==='furniture'){
    this.gesture={type:'twist',id:s.selected.userData.id,startAngle:angle,rotation:s.selected.rotation.y};
   }else this.gesture={type:'pinch',distance,zoom:this.zoom,panX:this.panX,panZ:this.panZ,
    view:this.viewportLock?{...this.viewportLock}:null,cx:(a.x+b.x)/2,cy:(a.y+b.y)/2};
   return;
  }
  if(this.pointers.size>2)return;
  const s=this.getStudio(),point=this.point(e);
  if(!s||!point)return;
  this.checkpoint();
  const scanned=!s.roomPlan&&s.architecture?.data?.scanProjection;
  if(scanned&&this.tool!=='select'){this.tool='select';this.updateTools();}
  if(this.tool==='column'){const plan=s.roomPlan||defaultRoomPlan(),x=Math.round(point.x*100)/100,z=Math.round(point.z*100)/100;if(Math.abs(x)>plan.w/2-.2||Math.abs(z)>plan.d/2-.2){this.options.onToast?.('ستون باید داخل محدوده اتاق باشد.');return;}if((plan.columns||[]).some(c=>Math.abs(c.x-x)<.4&&Math.abs(c.z-z)<.4)){this.options.onToast?.('محل ستون اشغال است.');return;}const col={id:'column-'+crypto.randomUUID(),x,z};if(s.setRoomPlan({...plan,columns:[...(plan.columns||[]),col]})){s.select(null);this.selectedArch=col.id;this.selectedWall=null;this.render();}return;}
  if(this.tool==='draw-floor'||this.tool==='draw-wall'){
   const plan=s.roomPlan||defaultRoomPlan();
   if(Math.abs(point.x)>plan.w/2||Math.abs(point.z)>plan.d/2){
    this.options.onToast?.('نقطه باید داخل محدوده ابعاد تعیین‌شده باشد.');return;
   }
   const vertex={x:Math.round(point.x*100)/100,z:Math.round(point.z*100)/100};
   if(this.drawingPoints.length&&Math.hypot(vertex.x-this.drawingPoints.at(-1).x,vertex.z-this.drawingPoints.at(-1).z)<.06)return;
   if(this.drawingPoints.length>=40){this.options.onToast?.('حداکثر ۴۰ رأس مجاز است.');return;}
   this.drawingPoints.push(vertex);
   this.render();return;
  }
  if(this.tool!=='select'){
   const plan=s.roomPlan||defaultRoomPlan(),snap=this.closestWall(point,plan);
   if(!snap){this.options.onToast?.('برای قرار دادن آیتم، روی دیوار بزن.');this.gesture=null;return;}
   const candidate={id:'room-'+Date.now()+'-'+Math.floor(Math.random()*10000),type:this.tool,wall:snap.wall,u:snap.u};
   const check=canPlaceRoomElement(plan,candidate);
   if(!check.valid){this.options.onToast?.(check.reason);return;}
   s.setRoomPlan({...plan,elements:[...plan.elements,candidate]});
   // Keep the chosen opening tool active for repeated placement; switch to
   // «انتخاب» only when the user explicitly taps that tool.
   this.selectedArch=candidate.id;this.selectedWall=null;
   this.render();return;
  }
  const candidates=(this.planItems||[]).filter(v=>planHit(v,point)).reverse();
  if(candidates.length){
   const last=this.lastPlanTap;
   const repeated=last&&performance.now()-last.time<900&&Math.hypot(e.clientX-last.x,e.clientY-last.y)<10;
   const i=repeated?candidates.findIndex(v=>v.mesh===last.mesh):-1;
   const {mesh}=candidates[(i+1)%candidates.length];
   this.lastPlanTap={mesh,x:e.clientX,y:e.clientY,time:performance.now()};
   s.select(mesh);s.onSelectionScreen?.();this.selectedArch=null;this.selectedWall=null;
   const pos=s.roomPlan?mesh.position:s.planPosition(mesh);
   this.gesture={type:'furniture',id:mesh.userData.id,dx:pos.x-point.x,dz:pos.z-point.z,startX:e.clientX,startY:e.clientY};
   this.render();return;
  }
  this.lastPlanTap=null;
  const arch=e.target.closest('[data-plan-el]');
  if(s.roomPlan){const column=(s.roomPlan.columns||[]).find(c=>c.id===arch?.dataset.planEl);if(column){s.select(null);this.selectedArch=column.id;this.selectedWall=null;this.gesture={type:'column',id:column.id,dx:column.x-point.x,dz:column.z-point.z};this.render();return;}
   const el=(arch?s.roomPlan.elements.find(x=>x.id===arch.dataset.planEl):null)||this.roomElementAt(point,s.roomPlan);
   if(el){s.select(null);this.selectedArch=el.id;this.selectedWall=null;this.gesture={type:'architecture',id:el.id,startX:e.clientX,startY:e.clientY,moved:false};this.render();return;}
  }
  const room=s.roomPlan||(scanned?{w:scanned.width,d:scanned.depth}:null);
  const wall=this.nearWall(point,room);
  if(wall){
   s.select(null);this.selectedArch=null;this.selectedWall=wall;
   const matrix=this.svg.getScreenCTM(),scale=1/(Math.max(.001,Math.abs(matrix?.a||1))*100);
   this.viewportLock=this.viewport?{...this.viewport}:this.viewportLock;
   this.gesture={type:'wall',wall,startX:e.clientX,startY:e.clientY,
    startW:room.w,startD:room.d,metersPerPixel:scale};
   this.render();return;
  }
  s.select(null);s.onSelectionScreen?.();this.selectedArch=null;this.selectedWall=null;
  if(this.nearRoomEdge(point,room)){this.gesture=null;this.render();return;}
  this.gesture={type:'pan',x:e.clientX,y:e.clientY,panX:this.panX,panZ:this.panZ,
    view:this.viewportLock?{...this.viewportLock}:null,
    sx:this.viewport?.width||6,sz:this.viewport?.height||5,
    pixelWidth:Math.max(1,this.svg.clientWidth),pixelHeight:Math.max(1,this.svg.clientHeight)};
  this.render();
 }
 move(e){
  if(!this.expanded||!this.pointers.has(e.pointerId))return;
  e.preventDefault();this.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  const s=this.getStudio(),g=this.gesture;if(!g||!s)return;
  if(this.pointers.size===2){
   const [a,b]=[...this.pointers.values()];
   if(g.type==='twist'){
    const mesh=s.items.find(m=>m.userData.id===g.id);
    if(!mesh)return;
    let delta=Math.atan2(b.y-a.y,b.x-a.x)-g.startAngle;
    delta=Math.atan2(Math.sin(delta),Math.cos(delta));
    s.select(mesh);s.rotate((g.rotation-delta)*180/Math.PI);
   }else if(g.type==='pinch'){
    this.zoom=clamp(g.zoom*len(a,b)/Math.max(20,g.distance),.55,7);
    const cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
    if(g.view){
     const w=g.view.width*g.zoom/this.zoom,h=g.view.height*g.zoom/this.zoom;
     const px=Math.max(1,this.svg.clientWidth),py=Math.max(1,this.svg.clientHeight);
     this.viewportLock={
      left:g.view.left+g.cx/px*g.view.width-cx/px*w,
      top:g.view.top+g.cy/py*g.view.height-cy/py*h,width:w,height:h
     };
    }else{
     this.panX=g.panX-(cx-g.cx)/Math.max(1,this.svg.clientWidth)*(this.viewport?.width||6);
     this.panZ=g.panZ-(cy-g.cy)/Math.max(1,this.svg.clientHeight)*(this.viewport?.height||5);
    }
    this.render();
   }
   return;
  }
  if(this.pointers.size!==1)return;
  const p=this.point(e);if(!p)return;
  if(g.type==='wall'&&(s.roomPlan||s.architecture?.data?.scanProjection)){
   const dx=(e.clientX-g.startX)*g.metersPerPixel,dz=(e.clientY-g.startY)*g.metersPerPixel;
   let w=g.startW,d=g.startD;
   if(g.wall.includes('east'))w+=dx;
   if(g.wall.includes('west'))w-=dx;
   if(g.wall.includes('south'))d+=dz;
   if(g.wall.includes('north'))d-=dz;
   const scan=!s.roomPlan&&s.architecture?.data?.scanProjection,min=scan ? .1 : 3.5,max=scan?30:14;
   w=clamp(Math.round(w*10)/10,min,max);d=clamp(Math.round(d*10)/10,min,max);
   if(scan){if(s.resizeProjectedRoom(w,d,scan.height)){this.syncRoomFields();this.render();}}
   else{const next=sizedRoomPlan(s.roomPlan,w,d);if(next&&s.setRoomPlan(next)){this.syncRoomFields();this.render();}}
  }else if(g.type==='furniture'){
   const mesh=s.items.find(m=>m.userData.id===g.id);
   if(!mesh)return;
   if(!g.moved&&Math.hypot(e.clientX-g.startX,e.clientY-g.startY)<5)return;
   g.moved=true;this.lastPlanTap=null;
   let x=p.x+g.dx,z=p.z+g.dz;
   if(s.roomPlan){
    const [w,,d]=mesh.userData.product.size,halfX=Math.min(s.roomPlan.w/2-.2,w/2+.1),halfZ=Math.min(s.roomPlan.d/2-.2,d/2+.1);
    x=clamp(x,-s.roomPlan.w/2+halfX,s.roomPlan.w/2-halfX);
    z=clamp(z,-s.roomPlan.d/2+halfZ,s.roomPlan.d/2-halfZ);
   }
   if(s.roomPlan)s.moveRoomFurniture(g.id,x,z);
   else s.moveObjectFromPlan(g.id,x,z);
  }else if(g.type==='column'&&s.roomPlan){const plan=s.roomPlan,col=plan.columns?.find(c=>c.id===g.id);if(!col)return;const x=clamp(Math.round((p.x+g.dx)*100)/100,-plan.w/2+.2,plan.w/2-.2),z=clamp(Math.round((p.z+g.dz)*100)/100,-plan.d/2+.2,plan.d/2-.2);if((plan.columns||[]).some(c=>c.id!==col.id&&Math.abs(c.x-x)<.4&&Math.abs(c.z-z)<.4))return;s.setRoomPlan({...plan,columns:plan.columns.map(c=>c.id===col.id?{...c,x,z}:c)});this.render();
  }else if(g.type==='architecture'&&s.roomPlan){
   if(Math.hypot(e.clientX-g.startX,e.clientY-g.startY)>8)g.moved=true;
   if(!g.moved)return;
   const el=s.roomPlan.elements.find(x=>x.id===g.id);
   if(!el)return;
   const snap=this.closestWall(p,s.roomPlan,el.type);if(!snap)return;
   const candidate={...el,wall:snap.wall,u:snap.u};
   if(canPlaceRoomElement(s.roomPlan,candidate).valid){
    s.setRoomPlan({...s.roomPlan,elements:s.roomPlan.elements.map(x=>x.id===el.id?candidate:x)});
    this.render();
   }
  }else if(g.type==='pan'){
   if(g.view){
    this.viewportLock={...g.view,
     left:g.view.left-(e.clientX-g.x)/g.pixelWidth*g.view.width,
     top:g.view.top-(e.clientY-g.y)/g.pixelHeight*g.view.height};
   }else{
    this.panX=g.panX-(e.clientX-g.x)/g.pixelWidth*g.sx;
    this.panZ=g.panZ-(e.clientY-g.y)/g.pixelHeight*g.sz;
   }
   this.render();
  }
 }
 end(e){
  if(!this.pointers.has(e.pointerId))return;
  this.pointers.delete(e.pointerId);
  try{this.svg.releasePointerCapture(e.pointerId);}catch{}
  // TV controls are exclusively opened by tapping its 3D panel in Studio.
  // Avoid stale one-finger drags after a two-finger twist/pinch.
  this.gesture=null;
 }
 render(){
  const studio=this.getStudio();if(!studio||!this.svg)return;
  const state=studio.model,plan=studio.roomPlan,scan=!plan&&studio.architecture?.data?.scanProjection?studio.architecture.data:null;
  const items=studio.items.filter(mesh=>mesh.visible!==false&&!mesh.userData.hidden).map(mesh=>{
   const pos=plan?{x:mesh.position.x,z:mesh.position.z}:studio.planPosition(mesh),k=plan?1:state.correction;
   const {index,product,asset,seats}=mesh.userData;
   const kind=planKind(index,product.name,asset?.category);
   const symbol=symbolFor(mesh,kind,()=>{
    if(!this.pendingPlanFrame)this.pendingPlanFrame=requestAnimationFrame(()=>{this.pendingPlanFrame=0;this.render();});
   });
   const angle=mesh.rotation.y+(plan?0:state.layoutYaw);
   return {mesh,index,kind,seats,round:/گرد|round/i.test(product.name),symbol,
    layer:kind==='rug'?-1:mesh.position.y+product.size[1]/2,
    ...planFootprint(mesh,symbol,k,angle,pos),angle};
  }).sort((a,b)=>a.layer-b.layer);
  this.planItems=items;
  const a=state.a,b=state.b;
  const lim=plan?[{x:-plan.w/2,z:-plan.d/2,w:0,d:0},{x:plan.w/2,z:plan.d/2,w:0,d:0}]:
   [...(!scan?[{x:a.x,z:a.z,w:0,d:0},{x:b.x,z:b.z,w:0,d:0}]:scan.floor.map(p=>({...p,w:0,d:0}))),...items];
  const minX=Math.min(...lim.map(v=>v.x-Math.max(v.w,v.d)*.7))-.75;
  const maxX=Math.max(...lim.map(v=>v.x+Math.max(v.w,v.d)*.7))+.75;
  const minZ=Math.min(...lim.map(v=>v.z-Math.max(v.w,v.d)*.7))-.75;
  const maxZ=Math.max(...lim.map(v=>v.z+Math.max(v.w,v.d)*.7))+.75;
  const baseX=(minX+maxX)/2,baseZ=(minZ+maxZ)/2;
  // Match the world viewBox aspect to the ACTUAL available SVG drawing surface.
  // The old hardcoded 320:250 ratio letterboxed the full-screen editor on tablets.
  const svgW=this.svg.clientWidth||320,svgH=this.svg.clientHeight||250;
  const aspect=Math.max(.2,Math.min(8,svgW/Math.max(1,svgH)));
  const span=Math.max(4.5,maxX-minX,(maxZ-minZ)*aspect)/this.zoom;
  const width=this.viewportLock?.width??span,height=width/aspect;
  // Preserve a zoomed/panned view when rotating the tablet without introducing
  // empty bands above/below the plan.
  if(this.viewportLock&&Math.abs(this.viewportLock.height-height)>.0001){
   const centerZ=this.viewportLock.top+this.viewportLock.height/2;
   this.viewportLock={...this.viewportLock,height,top:centerZ-height/2};
  }
  const left=this.viewportLock?.left??baseX+this.panX-width/2;
  const top=this.viewportLock?.top??baseZ+this.panZ-height/2;
  this.viewport={width,height,left,top};
  this.svg.setAttribute('viewBox',[num(left*100),num(top*100),num(width*100),num(height*100)].join(' '));
  // Thin half-metre graph-paper lines, not alternating chessboard squares.
  const gridPattern='<defs><pattern id="chido-plan-grid" width="50" height="50" patternUnits="userSpaceOnUse">'+
   '<rect width="50" height="50" fill="#f5f3ef"/>'+
   '<path d="M50 0V50M0 50H50" fill="none" stroke="#d5d2cc" stroke-width="0.8"/>'+
   '</pattern></defs>';
  const grid='';
  let architecture='';
  if(plan){
   const x=-plan.w*50,z=-plan.d*50;
   const wallPaths=[
    {side:'north',d:'M'+x+' '+z+'H'+(x+plan.w*100)},
    {side:'south',d:'M'+x+' '+(z+plan.d*100)+'H'+(x+plan.w*100)},
    {side:'west',d:'M'+x+' '+z+'V'+(z+plan.d*100)},
    {side:'east',d:'M'+(x+plan.w*100)+' '+z+'V'+(z+plan.d*100)}
   ];
   const perimeter=(plan.structureMode==='room'?wallPaths:[]).map(({side,d})=>{
    const removed=plan.hiddenWalls?.includes(side),selected=this.selectedWall===side;
    return '<path d="'+d+'" fill="none" stroke="'+(selected?'#24886b':removed?'#a8b2a9':'#697477')+
     '" stroke-width="'+(selected?30:removed?9:23)+'" '+(removed?'stroke-dasharray="19 15" ':'')+'pointer-events="none"/>';
   }).join('');
   const polygon=plan.structureMode==='floor'&&plan.floorPolygon?.length>=3
     ?'<polygon points="'+plan.floorPolygon.map(p=>p.x*100+','+p.z*100).join(' ')+'" fill="url(#chido-plan-grid)" stroke="#697477" stroke-width="12"/>':'';
   const segments=plan.structureMode==='walls'?(plan.wallSegments||[]).map(w=>
     '<path d="M'+w.x1*100+' '+w.z1*100+'L'+w.x2*100+' '+w.z2*100+'" fill="none" stroke="#697477" stroke-width="20"/>'
   ).join(''):'';
   architecture=(polygon||'<rect x="'+x+'" y="'+z+'" width="'+plan.w*100+'" height="'+plan.d*100+'" fill="'+(plan.structureMode==='walls'?'none':'url(#chido-plan-grid)')+'"/>')+perimeter+segments+
    '<path d="M'+x+' '+(z-45)+'h'+plan.w*100+'" stroke="#778a83" stroke-width="1.5"/>'+
    '<text x="0" y="'+(z-60)+'" font-size="19" fill="#495b55" text-anchor="middle">'+num(plan.w)+' m</text>'+
    '<text x="'+(x-48)+'" y="0" font-size="19" fill="#495b55" text-anchor="middle" transform="rotate(-90 '+(x-48)+' 0)">'+num(plan.d)+' m</text>';
   for(const column of plan.columns||[]){const selected=this.selectedArch===column.id;architecture+='<g data-plan-el="'+esc(column.id)+'" style="cursor:grab"><rect x="'+(column.x*100-20)+'" y="'+(column.z*100-20)+'" width="40" height="40" fill="#b3b3ac" stroke="'+(selected?'#24886b':'#59635e')+'" stroke-width="'+(selected?5:3)+'"/><text x="'+column.x*100+'" y="'+(column.z*100+5)+'" text-anchor="middle" font-size="12" pointer-events="none">ستون</text></g>';}
   for(const element of plan.elements){
    const spec=ROOM_SPECS[element.type],anchor=wallAnchor(plan,element.wall,element.u);
    const vertical=element.wall==='east'||element.wall==='west',length=spec.width*100;
    const isTV=element.type==='tv',selected=this.selectedArch===element.id;
    const x0=anchor.x*100,y0=anchor.z*100;
    architecture+='<g data-plan-el="'+esc(element.id)+'" style="cursor:grab">'+
      '<rect x="'+(x0-(vertical?11:length/2))+'" y="'+(y0-(vertical?length/2:11))+'" width="'+(vertical?22:length)+'" height="'+(vertical?length:22)+'" rx="2" fill="'+(isTV?'#bd91db':spec.color)+'" stroke="'+(selected?'#1e3b33':'#f9fafb')+'" stroke-width="'+(selected?6:3)+'"/>'+
      '<text x="'+x0+'" y="'+(y0+(vertical?-length/2-20:-22))+'" font-size="15" fill="#3a4c48" text-anchor="middle" pointer-events="none">'+esc(spec.label)+'</text></g>';
   }
  }
  if(scan){
   const p=scan.scanProjection,x=-p.width*50,z=-p.depth*50;
   architecture='<polygon points="'+scan.floor.map(p=>p.x*100+','+p.z*100).join(' ')+'" fill="url(#chido-plan-grid)" stroke="#a8b2a9" stroke-width="3"/>'+
    scan.walls.map(w=>{const side={'scan-right':'north','scan-left':'west','scan-back':'south','scan-end':'east'}[w.id];const active=this.selectedWall?.includes(side);return '<path d="M'+(w.x1*100)+' '+(w.z1*100)+'L'+(w.x2*100)+' '+(w.z2*100)+'" fill="none" stroke="'+(active?'#24886b':'#697477')+'" stroke-width="'+(active?30:20)+'"/>';}).join('')+
    '<text x="0" y="'+(z-36)+'" font-size="19" text-anchor="middle" fill="#495b55">'+num(p.width)+' m</text>'+
    '<text x="'+(x-40)+'" y="0" font-size="19" text-anchor="middle" fill="#495b55" transform="rotate(-90 '+(x-40)+' 0)">'+num(p.depth)+' m</text>';
  }
  if(this.drawingPoints.length){
   architecture+='<polyline points="'+this.drawingPoints.map(p=>p.x*100+','+p.z*100).join(' ')+'" fill="none" stroke="#0b9878" stroke-width="8" stroke-dasharray="10 4"/>'+
    this.drawingPoints.map(p=>'<circle cx="'+p.x*100+'" cy="'+p.z*100+'" r="12" fill="#0b9878"/>').join('');
  }
  const lengthAB=Math.hypot(a.x-b.x,a.z-b.z)/Math.max(.001,state.correction);
  const marks=plan||scan?'':'<path d="M'+a.x*100+' '+a.z*100+'L'+b.x*100+' '+b.z*100+'" stroke="#4b827c" stroke-width="2.5" stroke-dasharray="8 5"/>'+
    '<circle cx="'+a.x*100+'" cy="'+a.z*100+'" r="5" fill="#4b827c"/><circle cx="'+b.x*100+'" cy="'+b.z*100+'" r="5" fill="#4b827c"/>';
  const focus='<defs><filter id="plan-focus" x="-25%" y="-25%" width="150%" height="150%">'+
   '<feMorphology operator="dilate" radius="3" in="SourceAlpha" result="mask"/>'+
   '<feFlood flood-color="#00816c"/><feComposite in2="mask" operator="in"/>'+
   '<feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>';
  const objects=focus+items.map(v=>{
   const {mesh,x,z,w,d,angle}=v;
   return '<g data-object-id="'+mesh.userData.id+'" aria-label="'+esc(mesh.userData.product.name)+'" transform="translate('+x*100+' '+z*100+') rotate('+(-angle*180/Math.PI)+')" style="cursor:grab">'+
    planShape({...v,w:w*100,d:d*100},mesh===studio.selected)+'</g>';
  }).join('');
  this.svg.innerHTML=gridPattern+'<rect x="'+left*100+'" y="'+top*100+'" width="'+width*100+'" height="'+height*100+'" fill="url(#chido-plan-grid)"/>'+grid+architecture+marks+objects;
  const measure=this.panel.querySelector('[data-map-measure]');
  if(measure)measure.textContent=(plan?num(plan.w)+' × '+num(plan.d)+' متر · ':scan?num(scan.scanProjection.width)+' × '+num(scan.scanProjection.depth)+' متر · ':'A—B '+num(lengthAB)+' متر · ')+items.length.toLocaleString('fa-IR')+' مدل · '+Math.round(this.zoom*100)+'٪';
  const selected=studio.selected;
  const angle=selected?Math.round(Math.atan2(Math.sin(selected.rotation.y),Math.cos(selected.rotation.y))*180/Math.PI):0;
  this.angleInput.value=String(angle);this.angleInput.disabled=!selected;
  for(const key of ['[data-map-left]','[data-map-right]'])this.panel.querySelector(key).disabled=!selected;
  const arch=plan?.elements.find(el=>el.id===this.selectedArch)||plan?.columns?.find(el=>el.id===this.selectedArch);
  this.panel.querySelector('[data-map-remove]').disabled=!selected&&!arch&&!this.selectedWall;
  const deleteBtn=this.panel.querySelector('[data-plan-delete]');
  deleteBtn.disabled=!selected&&!arch&&!this.selectedWall;
  deleteBtn.textContent=this.selectedWall&&plan?.hiddenWalls?.includes(this.selectedWall)?'↶ بازگرداندن دیوار':this.selectedWall?'× حذف دیوار':'× حذف';
  this.panel.querySelector('[data-map-angle-value]').textContent=angle.toLocaleString('fa-IR')+'°';
  this.panel.querySelector('[data-map-selected]').textContent=arch?ROOM_SPECS[arch.type].label+' · '+num(arch.u)+' متر روی دیوار '+arch.wall:
   this.selectedWall?'دیوار '+this.selectedWall+' · برای تغییر ابعاد بکش':
   selected?selected.userData.product.name:'یک آیتم یا دیوار را انتخاب و جابه‌جا کن؛ چرخش مبل با دو انگشت';
 }
}
