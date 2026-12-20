// Full-screen room editor built on Chido's existing Studio and live furniture scene.
// The 2D canvas only edits spatial/architecture data. No second 3D engine.
import * as THREE from './vendor/three.module.js';
import {ROOM_SPECS,defaultRoomPlan,canPlaceRoomElement,sizedRoomPlan,wallLength,wallAnchor,roomWalls,roomOutline,elementSpec,projectRoomWall,nearestRoomWall,replaceRoomWall,moveRoomWall,resizeRoomOpening} from './room-plan.js?v=20261220cad5';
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
  this.drawingPoints=[];this.boundaryWall=null;this.drawingPreview=null;
  panel.querySelector('[data-plan-finish-drawing]').onclick=()=>this.finishDrawing();
  panel.querySelector('[data-plan-cancel-drawing]').onclick=()=>this.cancelDrawing();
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
  for(const input of panel.querySelectorAll('[data-room-width],[data-room-depth],[data-room-height],[data-element-width]')){
   input.addEventListener('click',()=>this.openNumberPad(input));
   input.addEventListener('focus',()=>this.openNumberPad(input));
  }
  this.numberPad?.querySelectorAll('[data-room-num]').forEach(button=>button.addEventListener('click',()=>{
   if(!this.numberTarget)return;
   const input=this.numberTarget,key=button.dataset.roomNum;
   if(key==='ثبت'){
    const value=Number(this.numberBuffer);
    if(!this.numberBuffer||!Number.isFinite(value)||value<=0)return;
    const old=input.value;input.value=String(value);this.closeNumberPad();
    const ok=input.hasAttribute('data-element-width')?this.applyElementSettings(false,true):this.applyDimensions(true);
    if(ok===false)input.value=old;
    return;
   }
   if(key==='پاک'){this.numberBuffer='';this.numberReplace=false;}
   else if(key==='⌫'){this.numberBuffer=this.numberBuffer.slice(0,-1);this.numberReplace=false;}
   else{
    if(this.numberReplace){this.numberBuffer='';this.numberReplace=false;}
    if(this.numberBuffer.length<9&&(key!=='.'||!this.numberBuffer.includes('.')))this.numberBuffer+=key;
   }
   this.numberPad.querySelector('.room-number-preview').textContent=this.numberBuffer||'۰';
  }));
  panel.querySelector('[data-plan-create]').onclick=()=>this.applyDimensions();
  const toolSelect=panel.querySelector('[data-plan-tool-select]');
  if(toolSelect)toolSelect.onchange=()=>{this.tool=toolSelect.value;this.selectedArch=null;this.selectedWall=null;this.updateTools();};
  panel.querySelectorAll('[data-plan-tool]').forEach(btn=>btn.onclick=()=>{
   if(this.getStudio()?.architecture?.data?.scanProjection&&btn.dataset.planTool==='boundary')return;
   this.tool=this.tool===btn.dataset.planTool?'select':btn.dataset.planTool;
   this.closeNumberPad();this.selectedArch=null;this.selectedWall=null;this.drawingPoints=[];this.boundaryWall=null;this.drawingPreview=null;this.boundaryCandidate=null;if(this.tool!=='select')this.getStudio()?.select(null);this.updateTools();this.render();
   if(this.tool==='boundary')this.options.onToast?.('از روی یک دیوار شروع کن، گوشه‌ها را ۹۰ درجه رسم کن و به همان دیوار برگرد.');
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
  this.elementSettings=panel.querySelector('#planElementSettings');
  this.elementSettings.querySelector('[data-element-apply]').onclick=()=>this.applyElementSettings();
  this.elementSettings.querySelector('[data-element-delete]').onclick=()=>{this.checkpoint();this.removeSelected();};
  this.elementSettings.querySelector('[data-element-model]').onchange=()=>{this.applyElementSettings(true);};
  this.elementSettings.querySelector('[data-element-width]').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();this.applyElementSettings();}});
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
   if((e.key==='Delete'||e.key==='Backspace')&&this.expanded&&!['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)){e.preventDefault();this.removeSelected();}
  });
 }
 editorPlan(){
  const s=this.getStudio(),scan=s?.architecture?.data?.scanProjection;
  if(s?.roomPlan)return s.roomPlan;
  if(scan)return {...defaultRoomPlan(),w:scan.width,d:scan.depth,elements:scan.elements||[],columns:s.architecture.data.columns||[],scanned:true};
  return null;
 }
 commitPlan(plan){
  const s=this.getStudio();if(!s)return false;
  return plan.scanned?s.editProjectedRoomFeatures(plan.elements,plan.columns):s.setRoomPlan(plan);
 }
 updateElementSettings(){
  const panel=this.elementSettings;if(!panel)return;
  const plan=this.editorPlan(),item=plan?.elements.find(e=>e.id===this.selectedArch);
  const column=plan?.columns?.find(e=>e.id===this.selectedArch);
  panel.hidden=!this.expanded||(!item&&!column);if(panel.hidden){delete panel.dataset.key;return;}
  const spec=elementSpec(item),key=column?column.id:item.id+':'+item.type+':'+spec.width;
  if(panel.dataset.key===key)return;panel.dataset.key=key;
  panel.querySelector('[data-element-title]').textContent=column?'ستون':({window:'پنجره',door:'در ورودی',kitchen:'اپن آشپزخانه',hallway:'راهرو',tv:'تلویزیون'}[spec.kind]||spec.label);
  panel.querySelector('[data-element-model-label]').hidden=!item?.type.startsWith('win_');
  panel.querySelector('[data-element-width-label]').hidden=!item||item.type==='tv';
  panel.querySelector('[data-element-apply]').hidden=!item||item.type==='tv';
  if(item){panel.querySelector('[data-element-model]').value=item.type;panel.querySelector('[data-element-width]').value=num(spec.width);}
 }
 applyElementSettings(modelChange=false,silent=false){
  const plan=this.editorPlan(),old=plan?.elements.find(e=>e.id===this.selectedArch);if(!old)return;
  const panel=this.elementSettings,width=Number(panel.querySelector('[data-element-width]').value),type=old.type.startsWith('win_')?panel.querySelector('[data-element-model]').value:old.type;
  let candidate={...old,type,width:Math.round(width*100)/100};
  if(modelChange&&type!==old.type){const suggested={...candidate,width:ROOM_SPECS[type].width};if(canPlaceRoomElement(plan,suggested).valid)candidate=suggested;}
  const check=canPlaceRoomElement(plan,candidate);
  if(!check.valid){if(!silent)this.options.onToast?.(check.reason);delete panel.dataset.key;this.updateElementSettings();return false;}
  this.checkpoint();
  if(!this.commitPlan({...plan,elements:plan.elements.map(e=>e.id===old.id?candidate:e)})){if(!silent)this.options.onToast?.('تنظیمات ثبت نشد.');return false;}
  this.render();return true;
 }
 axisPoint(p,old){
  const dx=p.x-old.x,dz=p.z-old.z;
  return Math.abs(dx)>=Math.abs(dz)?{x:Math.round(p.x*100)/100,z:old.z}:{x:old.x,z:Math.round(p.z*100)/100};
 }
 boundaryPoint(point){
  const plan=this.editorPlan();if(!plan||plan.scanned||plan.structureMode!=='room')return;
  const walls=roomWalls(plan);
  if(this.boundaryCandidate)return;
  if(!this.drawingPoints.length){
   const snap=nearestRoomWall(plan,point,.65);if(!snap){this.options.onToast?.('نقطه شروع را روی دیوار قرار بده.');return;}
   this.boundaryWall=snap.wall;this.drawingPoints=[{x:Math.round(snap.point.x*100)/100,z:Math.round(snap.point.z*100)/100}];this.render();return;
  }
  const old=this.drawingPoints.at(-1),host=walls.find(w=>w.id===this.boundaryWall);
  if(!host)return;
  let next=this.axisPoint(point,old);
  const hit=projectRoomWall(host,point),horizontal=Math.abs(host.z1-host.z2)<.005;
  if(this.drawingPoints.length>=3&&hit.distance<.55){
   const back=horizontal?{x:old.x,z:host.z1}:{x:host.x1,z:old.z};
   if(projectRoomWall(host,back).distance<.015&&Math.hypot(back.x-old.x,back.z-old.z)>.08){
    const candidate=replaceRoomWall(plan,this.boundaryWall,[...this.drawingPoints,back]);
    if(candidate){
     this.boundaryCandidate=candidate;this.drawingPoints.push(back);this.drawingPreview=null;this.updateTools();this.render();return;
    }
    this.options.onToast?.('مسیر باید بدون تقاطع باشد و روی بازشوهای قبلی نیفتد.');return;
   }
  }
  if(Math.abs(next.x)>7||Math.abs(next.z)>7||Math.hypot(next.x-old.x,next.z-old.z)<.12||this.drawingPoints.length>=38)return;
  this.drawingPoints.push(next);this.drawingPreview=null;this.updateTools();this.render();
 }
 checkpoint(){const s=this.getStudio();if(!s?.exportState||!this.expanded)return;const state=s.exportState();if(this.historyOwner!==s){this.historyOwner=s;this.undoStack=[];this.redoStack=[];}const key=JSON.stringify(state);if(this.undoStack.at(-1)?.key===key)return;this.undoStack.push({state,key});if(this.undoStack.length>24)this.undoStack.shift();this.redoStack=[];this.updateHistoryButtons();}
 updateHistoryButtons(){this.panel.querySelector('[data-plan-undo]').disabled=!this.undoStack.length;this.panel.querySelector('[data-plan-redo]').disabled=!this.redoStack.length;}
 historyStep(redo){const s=this.getStudio();if(!s)return;const from=redo?this.redoStack:this.undoStack,to=redo?this.undoStack:this.redoStack;let next=from.pop();const state=s.exportState(),key=JSON.stringify(state);while(next&&next.key===key)next=from.pop();if(!next){this.updateHistoryButtons();return;}to.push({state,key});const pendingPlacement=s.roomPendingPlacement;s.clear();s.restoreState(next.state,{roomPendingPlacement:pendingPlacement});s.flushRoomGeometry();this.selectedArch=null;this.selectedWall=null;this.drawingPoints=[];this.boundaryWall=null;this.drawingPreview=null;this.boundaryCandidate=null;this.tool='select';this.syncRoomFields();this.updateTools();this.render();this.updateHistoryButtons();}
 updateTools(){
  const finish=this.panel.querySelector('[data-plan-finish-drawing]'),actions=this.panel.querySelector('#planDrawActions');
  if(actions)actions.hidden=!['draw-floor','draw-wall','boundary'].includes(this.tool);
  finish.textContent='✓ تأیید';finish.disabled=this.tool==='boundary'&&!this.boundaryCandidate&&this.drawingPoints.length<3;
  this.panel.querySelectorAll('[data-plan-tool]').forEach(b=>b.classList.toggle('active',b.dataset.planTool===this.tool));
  const menu=this.panel.querySelector('[data-plan-tool-select]');if(menu)menu.value=this.tool;
 }
 cancelDrawing(){
  this.drawingPoints=[];this.boundaryWall=null;this.drawingPreview=null;this.boundaryCandidate=null;this.tool='select';this.updateTools();this.render();
 }
 finishDrawing(){
  if(this.tool==='boundary'){
   const plan=this.editorPlan();
   let candidate=this.boundaryCandidate;
   if(!candidate&&plan&&this.drawingPoints.length>=3){
    const host=roomWalls(plan).find(w=>w.id===this.boundaryWall),last=this.drawingPoints.at(-1);
    if(host){const back=projectRoomWall(host,last);if(back&&((Math.abs(back.point.x-last.x)<.005)||(Math.abs(back.point.z-last.z)<.005))){
     const route=back.distance<.015?this.drawingPoints:[...this.drawingPoints,back.point];candidate=replaceRoomWall(plan,this.boundaryWall,route);
    }}
   }
   if(!candidate){this.options.onToast?.('مسیر را با زاویه ۹۰ درجه به همان دیوار برگردان.');return;}
   this.checkpoint();if(!this.commitPlan(candidate))return;this.cancelDrawing();this.syncRoomFields();return;
  }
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
  for(const b of this.panel.querySelectorAll('[data-room-mode],[data-plan-tool="boundary"]'))b.disabled=!!scan;
  if(scan){if(this.tool==='boundary')this.tool='select';this.panel.querySelector('[data-room-width]').value=num(scan.width);this.panel.querySelector('[data-room-depth]').value=num(scan.depth);this.panel.querySelector('[data-room-height]').value=num(scan.height);this.updateTools();}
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
  this.numberTarget=input;this.numberReplace=true;this.numberBuffer=input.value;
  this.numberPad.hidden=false;
  this.numberPad.querySelector('.room-number-preview').textContent=input.value;
  input.blur();
 }
 closeNumberPad(){if(this.numberPad)this.numberPad.hidden=true;this.numberTarget=null;}
 setExpanded(value){
  this.expanded=!!value;
  this.panel.closest('#overlay')?.classList.toggle('cad-active',this.expanded);
  this.panel.classList.toggle('expanded',this.expanded);
  this.panel.querySelector('[data-map-expand]').textContent=this.expanded?'×':'2D';
  this.panel.querySelector('[data-map-expand]').setAttribute('aria-label',this.expanded?'بستن پلان':'باز کردن پلان');
  const wasExpanded=this.pointers.size>=0&&this._previousExpanded===true;
  this._previousExpanded=this.expanded;
  this.pointers.clear();this.gesture=null;
  if(!this.expanded)this.closeNumberPad();if(!this.expanded){this.drawingPoints=[];this.boundaryWall=null;this.drawingPreview=null;this.boundaryCandidate=null;this.tool='select';this.selectedArch=null;}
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
 applyDimensions(silent=false){
  const s=this.getStudio();if(!s)return;
  
  const w=Number(this.panel.querySelector('[data-room-width]').value);
  const d=Number(this.panel.querySelector('[data-room-depth]').value);
  if(!s.roomPlan&&s.architecture?.data?.scanProjection){
   const h=Number(this.panel.querySelector('[data-room-height]').value);
   if(!s.resizeProjectedRoom(w,d,h)){if(!silent)this.options.onToast?.('ابعاد معتبر نیست.');this.syncRoomFields();return false;}
   this.syncRoomFields();this.fit();if(!silent)this.options.onToast?.('ابعاد اتاق اسکن‌شده اصلاح شد.');return true;
  }
  const next=s.roomPlan?sizedRoomPlan(s.roomPlan,w,d):sizedRoomPlan(defaultRoomPlan(),w,d);
  if(!next||!s.setRoomPlan(next)){if(!silent)this.options.onToast?.('ابعاد معتبر نیست یا پنجره‌ها و درها در ابعاد جدید جا نمی‌شوند.');this.syncRoomFields();return false;}
  this.syncRoomFields();this.fit();
  if(!silent)this.options.onToast?.('ابعاد اتاق اعمال شد: '+num(next.w)+' × '+num(next.d)+' متر');return true;
 }
 closestWall(point,plan,type=this.tool,old=null){
  const kind=type==='window'?'win_std_2':type,spec=elementSpec(old||kind);
  if(!spec)return null;
  const matrix=this.svg.getScreenCTM(),radius=Math.max(.30,Math.min(1.2,42/(Math.max(.001,Math.abs(matrix?.a||1))*100)));
  const walls=roomWalls(plan).map(w=>projectRoomWall(w,point)).filter(v=>v&&v.distance<=radius).sort((a,b)=>a.distance-b.distance);
  for(const v of walls){
   const width=old?spec.width:Math.min(spec.width,Math.floor((v.length-.38)*100)/100);if(width<.30||width>v.length-.359)continue;
   const lo=Math.ceil((width/2+.18-.00001)*100)/100,hi=Math.floor((v.length-width/2-.18+.00001)*100)/100;if(hi<lo)continue;
   const u=Math.round(clamp(v.u,lo,hi)*100)/100;
   const candidate={id:old?.id||'pending',type:kind,wall:v.wall,u,width};
   if(canPlaceRoomElement(plan,candidate).valid)return {wall:v.wall,u,width,type:kind};
  }
  return null;
 }
 roomElementAt(point,plan){
  if(!plan)return null;
  // Larger touch zone around an opening. This wins over both wall resize and pan.
  let closest=null,min=Infinity;
  for(const el of plan.elements){
   const anchor=wallAnchor(plan,el.wall,el.u),spec=elementSpec(el),w=roomWalls(plan).find(w=>w.id===el.wall);if(!spec||!anchor||!w)continue;
   const vertical=Math.abs(w.x2-w.x1)<.005;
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
  if(plan.outline||plan.structureMode==='walls')return roomWalls(plan,{includeHidden:true}).map(w=>projectRoomWall(w,point)).filter(v=>v&&v.distance<=.25).sort((a,b)=>a.distance-b.distance)[0]?.wall||null;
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
  if(this.selectedArch&&this.editorPlan()){
   const old=this.editorPlan(),plan={...old,elements:old.elements.filter(e=>e.id!==this.selectedArch),columns:(old.columns||[]).filter(e=>e.id!==this.selectedArch)};
   this.commitPlan(plan);this.selectedArch=null;this.render();return;
  }
  if(this.selectedWall&&s.roomPlan){
   const wall=this.selectedWall;
   if(!roomWalls(s.roomPlan,{includeHidden:true}).some(w=>w.id===wall)){this.options.onToast?.('برای حذف، روی خود دیوار بزن نه گوشه.');return;}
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
  this.closeNumberPad();this.checkpoint();
  const scanned=!s.roomPlan&&s.architecture?.data?.scanProjection;
  if(scanned&&this.tool==='boundary'){this.tool='select';this.updateTools();}
  const editPlan=this.editorPlan();
  if(this.tool==='boundary'){this.boundaryPoint(point);this.gesture={type:'boundary',x:e.clientX,y:e.clientY};return;}
  if(this.tool==='column'){const plan=editPlan||defaultRoomPlan(),x=Math.round(point.x*100)/100,z=Math.round(point.z*100)/100;if(Math.abs(x)>plan.w/2-.2||Math.abs(z)>plan.d/2-.2){this.options.onToast?.('ستون باید داخل محدوده اتاق باشد.');return;}if((plan.columns||[]).some(c=>Math.abs(c.x-x)<.4&&Math.abs(c.z-z)<.4)){this.options.onToast?.('محل ستون اشغال است.');return;}const col={id:'column-'+crypto.randomUUID(),x,z};if(this.commitPlan({...plan,columns:[...(plan.columns||[]),col]})){s.select(null);this.selectedArch=col.id;this.selectedWall=null;this.tool='select';this.updateTools();this.render();}return;}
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
  if(this.tool!=='select'&&this.tool!=='move'){
   const plan=editPlan||defaultRoomPlan(),snap=this.closestWall(point,plan);
   if(!snap){if(this.selectedArch){this.selectedArch=null;this.selectedWall=null;this.tool='select';this.updateTools();this.render();}else this.options.onToast?.('روی یک دیوار با فضای کافی بزن.');this.gesture=null;return;}
   const candidate={id:'room-'+Date.now()+'-'+Math.floor(Math.random()*10000),type:snap.type,wall:snap.wall,u:snap.u,width:snap.width};
   const check=canPlaceRoomElement(plan,candidate);
   if(!check.valid){this.options.onToast?.(check.reason);return;}
   if(!this.commitPlan({...plan,elements:[...plan.elements,candidate]})){this.options.onToast?.('قرار دادن آیتم ناموفق بود.');return;}
   s.select(null);this.selectedArch=candidate.id;this.selectedWall=null;this.tool='move';this.updateTools();
   this.render();return;
  }
  const handle=e.target?.closest?.('[data-plan-resize]');
  if(handle&&editPlan&&this.tool==='move'){const id=handle.dataset.planResize,edge=Number(handle.dataset.edge);this.gesture={type:'resize-opening',id,edge,plan:structuredClone(editPlan)};return;}
  const directArch=e.target?.closest?.('[data-plan-el]');
  const candidates=directArch?[]:(this.planItems||[]).filter(v=>planHit(v,point)).reverse();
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
  const arch=e.target?.closest?.('[data-plan-el]');
  if(editPlan){const column=(editPlan.columns||[]).find(c=>c.id===arch?.dataset.planEl);if(column){s.select(null);this.selectedArch=column.id;this.selectedWall=null;this.gesture={type:'column',id:column.id,dx:column.x-point.x,dz:column.z-point.z};this.render();return;}
   const el=(arch?editPlan.elements.find(x=>x.id===arch.dataset.planEl):null)||this.roomElementAt(point,editPlan);
   if(el){s.select(null);this.selectedArch=el.id;this.selectedWall=null;this.gesture={type:'architecture',id:el.id,startX:e.clientX,startY:e.clientY,moved:false};this.render();return;}
  }
  const room=editPlan;
  const wall=this.tool==='move'&&room&&!room.scanned?nearestRoomWall(room,point,.30)?.wall||this.nearWall(point,room):this.nearWall(point,room);
  if(wall){
   s.select(null);this.selectedArch=null;this.selectedWall=wall;
   const matrix=this.svg.getScreenCTM(),scale=1/(Math.max(.001,Math.abs(matrix?.a||1))*100);
   this.viewportLock=this.viewport?{...this.viewport}:this.viewportLock;
   this.gesture={type:!room.scanned&&room.structureMode==='room'&&(this.tool==='move'||room.outline)?'move-wall':room.outline?'select-wall':'wall',wall,plan:structuredClone(room),origin:point,startX:e.clientX,startY:e.clientY,
    startW:room.w,startD:room.d,metersPerPixel:scale};
   this.render();return;
  }
  s.select(null);s.onSelectionScreen?.();this.selectedArch=null;this.selectedWall=null;
  if(!room?.outline&&this.nearRoomEdge(point,room)){this.gesture=null;this.render();return;}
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
  if(g.type==='boundary'){if(this.drawingPoints.length&&!this.boundaryCandidate){this.drawingPreview=this.axisPoint(p,this.drawingPoints.at(-1));this.render();}return;}
  if(g.type==='move-wall'){
   const host=roomWalls(g.plan).find(w=>w.id===g.wall);if(!host)return;
   const delta=Math.abs(host.x2-host.x1)<.005?p.x-g.origin.x:p.z-g.origin.z;
   const next=moveRoomWall(g.plan,g.wall,delta);
   if(next&&this.commitPlan(next)){this.syncRoomFields();this.render();}return;
  }
  if(g.type==='resize-opening'){
   const el=g.plan.elements.find(e=>e.id===g.id),host=el&&roomWalls(g.plan).find(w=>w.id===el.wall);if(!host)return;
   const hit=projectRoomWall(host,p),next=hit&&resizeRoomOpening(g.plan,g.id,g.edge,hit.u);
   if(next&&this.commitPlan(next))this.render();return;
  }
  if(g.type==='wall'&&(s.roomPlan||s.architecture?.data?.scanProjection)){
   const dx=(e.clientX-g.startX)*g.metersPerPixel,dz=(e.clientY-g.startY)*g.metersPerPixel;
   let w=g.startW,d=g.startD;
   if(g.wall.includes('east'))w+=dx;
   if(g.wall.includes('west'))w-=dx;
   if(g.wall.includes('south'))d+=dz;
   if(g.wall.includes('north'))d-=dz;
   const scan=!s.roomPlan&&s.architecture?.data?.scanProjection,min=scan ? .1 : .5,max=scan?30:14;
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
  }else if(g.type==='column'&&this.editorPlan()){const plan=this.editorPlan(),col=plan.columns?.find(c=>c.id===g.id);if(!col)return;const x=clamp(Math.round((p.x+g.dx)*100)/100,-plan.w/2+.2,plan.w/2-.2),z=clamp(Math.round((p.z+g.dz)*100)/100,-plan.d/2+.2,plan.d/2-.2);if((plan.columns||[]).some(c=>c.id!==col.id&&Math.abs(c.x-x)<.4&&Math.abs(c.z-z)<.4))return;this.commitPlan({...plan,columns:plan.columns.map(c=>c.id===col.id?{...c,x,z}:c)});this.render();
  }else if(g.type==='architecture'&&this.editorPlan()){
   if(Math.hypot(e.clientX-g.startX,e.clientY-g.startY)>8)g.moved=true;
   if(!g.moved)return;
   const plan=this.editorPlan(),el=plan.elements.find(x=>x.id===g.id);
   if(!el)return;
   const snap=this.closestWall(p,plan,el.type,el);if(!snap)return;
   const candidate={...el,wall:snap.wall,u:snap.u};
   if(canPlaceRoomElement(plan,candidate).valid){
    this.commitPlan({...plan,elements:plan.elements.map(x=>x.id===el.id?candidate:x)});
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
  if(e.type==='pointerup'&&this.tool==='boundary'&&this.gesture?.type==='boundary'&&Math.hypot(e.clientX-this.gesture.x,e.clientY-this.gesture.y)>12){const p=this.point(e);if(p)this.boundaryPoint(p);}
  this.pointers.delete(e.pointerId);
  try{this.svg.releasePointerCapture(e.pointerId);}catch{}
  // TV controls are exclusively opened by tapping its 3D panel in Studio.
  // Avoid stale one-finger drags after a two-finger twist/pinch.
  this.gesture=null;
 }
 renderFeatures(plan){let architecture='';if(!plan)return architecture;
   for(const column of plan.columns||[]){const selected=this.selectedArch===column.id;architecture+='<g data-plan-el="'+esc(column.id)+'" style="cursor:grab"><rect x="'+(column.x*100-20)+'" y="'+(column.z*100-20)+'" width="40" height="40" fill="#b3b3ac" stroke="'+(selected?'#24886b':'#59635e')+'" stroke-width="'+(selected?5:3)+'"/><text x="'+column.x*100+'" y="'+(column.z*100+5)+'" text-anchor="middle" font-size="12" pointer-events="none">ستون</text></g>';}
   for(const element of plan.elements){
    const spec=elementSpec(element),anchor=wallAnchor(plan,element.wall,element.u),host=roomWalls(plan).find(w=>w.id===element.wall);if(!spec||!anchor||!host)continue;
    const vertical=Math.abs(host.x2-host.x1)<.005,length=spec.width*100;
    const selected=this.selectedArch===element.id,x0=anchor.x*100,y0=anchor.z*100;
    // Local x runs along the wall, local y points out of the room.
    const tx=vertical?0:1,tz=vertical?1:0,[nx,nz]=host.normal;
    const transform='matrix('+tx+' '+tz+' '+nx+' '+nz+' '+x0+' '+y0+')';
    const stroke=selected?'#1e3b33':'#52615b',half=length/2;
    let shape='';
    if(spec.kind==='tv'){
     shape='<rect x="'+(-half)+'" y="-47" width="'+length+'" height="30" rx="3" fill="#c5add8" stroke="'+stroke+'" stroke-width="3"/>'+
      '<rect x="'+(-half+6)+'" y="-23" width="'+Math.max(1,length-12)+'" height="7" rx="2" fill="#282738"/><path d="M-12 -28H12" stroke="#282738" stroke-width="4"/>';
    }else if(spec.kind==='kitchen'){
     shape='<rect x="'+(-half)+'" y="-11" width="'+length+'" height="25" fill="#ece8db" stroke="'+stroke+'" stroke-width="3"/>'+
      '<rect x="'+(-half)+'" y="12" width="'+length+'" height="22" rx="2" fill="#9bc4a7" stroke="#52615b" stroke-width="2"/>'+
      [-1,1].map(sign=>'<circle cx="'+(sign*length/4)+'" cy="57" r="'+Math.min(15,length/5)+'" fill="#d5c5ad" stroke="#52615b" stroke-width="3"/>').join('');
    }else if(spec.kind==='hallway'){
     shape='<rect x="'+(-half)+'" y="-13" width="'+length+'" height="70" fill="#f5f3ef"/>'+
      '<path d="M'+(-half)+' -10V70M'+half+' -10V70" stroke="#697477" stroke-width="13" fill="none"/>'+
      '<path d="M0 7V52" stroke="#a3aaa4" stroke-width="2" stroke-dasharray="6 6"/>';
    }else{
     shape='<rect x="'+(-half)+'" y="-11" width="'+length+'" height="22" rx="2" fill="'+spec.color+'" stroke="'+(selected?stroke:'#f9fafb')+'" stroke-width="'+(selected?5:3)+'"/>';
    }
    architecture+='<g data-plan-el="'+esc(element.id)+'" style="cursor:grab"><g transform="'+transform+'">'+shape+'</g>'+
      '<text x="'+x0+'" y="'+(y0+(vertical?-half-20:-25))+'" font-size="15" fill="#3a4c48" text-anchor="middle" pointer-events="none">'+esc(spec.kind==='window'?'پنجره':spec.kind==='door'?'در':spec.kind==='hallway'?'راهرو':spec.kind==='kitchen'?'اپن':'TV')+' · '+num(spec.width)+'م'+'</text>';
    if(selected&&this.tool==='move'&&!['tv'].includes(spec.kind)){
     const scale=Math.max(.001,Math.abs(this.svg.getScreenCTM()?.a||1)),r=Math.max(8,Math.min(24,11/scale));
     for(const edge of [-1,1])architecture+='<circle data-plan-resize="'+esc(element.id)+'" data-edge="'+edge+'" cx="'+(x0+tx*edge*half)+'" cy="'+(y0+tz*edge*half)+'" r="'+r+'" fill="#fff" stroke="#0a8970" stroke-width="4" style="cursor:ew-resize"/>';
    }
    architecture+='</g>';

   }
  return architecture;
 }
 render(){
  const studio=this.getStudio();if(!studio||!this.svg)return;this.updateElementSettings();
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
   const wallPaths=plan.outline?roomWalls(plan,{includeHidden:true}).map(w=>({side:w.id,d:'M'+w.x1*100+' '+w.z1*100+'L'+w.x2*100+' '+w.z2*100})): [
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
   const polygon=plan.outline&&plan.structureMode==='room'?'<polygon points="'+roomOutline(plan).map(p=>p.x*100+','+p.z*100).join(' ')+'" fill="url(#chido-plan-grid)"/>' : plan.structureMode==='floor'&&plan.floorPolygon?.length>=3
     ?'<polygon points="'+plan.floorPolygon.map(p=>p.x*100+','+p.z*100).join(' ')+'" fill="url(#chido-plan-grid)" stroke="#697477" stroke-width="12"/>':'';
   const segments=plan.structureMode==='walls'?(plan.wallSegments||[]).map(w=>
     '<path d="M'+w.x1*100+' '+w.z1*100+'L'+w.x2*100+' '+w.z2*100+'" fill="none" stroke="#697477" stroke-width="20"/>'
   ).join(''):'';
   architecture=(polygon||'<rect x="'+x+'" y="'+z+'" width="'+plan.w*100+'" height="'+plan.d*100+'" fill="'+(plan.structureMode==='walls'?'none':'url(#chido-plan-grid)')+'"/>')+perimeter+segments+
    '<path d="M'+x+' '+(z-45)+'h'+plan.w*100+'" stroke="#778a83" stroke-width="1.5"/>'+
    '<text x="0" y="'+(z-60)+'" font-size="19" fill="#495b55" text-anchor="middle">'+num(plan.w)+' m</text>'+
    '<text x="'+(x-48)+'" y="0" font-size="19" fill="#495b55" text-anchor="middle" transform="rotate(-90 '+(x-48)+' 0)">'+num(plan.d)+' m</text>';
   architecture+=this.renderFeatures(plan);
  }
  if(scan){
   const p=scan.scanProjection,x=-p.width*50,z=-p.depth*50;
   architecture='<polygon points="'+scan.floor.map(p=>p.x*100+','+p.z*100).join(' ')+'" fill="url(#chido-plan-grid)" stroke="#a8b2a9" stroke-width="3"/>'+
    scan.walls.map(w=>{const side={'scan-right':'north','scan-left':'west','scan-back':'south','scan-end':'east'}[w.id];const active=this.selectedWall?.includes(side);return '<path d="M'+(w.x1*100)+' '+(w.z1*100)+'L'+(w.x2*100)+' '+(w.z2*100)+'" fill="none" stroke="'+(active?'#24886b':'#697477')+'" stroke-width="'+(active?30:20)+'"/>';}).join('')+
    '<text x="0" y="'+(z-36)+'" font-size="19" text-anchor="middle" fill="#495b55">'+num(p.width)+' m</text>'+
    '<text x="'+(x-40)+'" y="0" font-size="19" text-anchor="middle" fill="#495b55" transform="rotate(-90 '+(x-40)+' 0)">'+num(p.depth)+' m</text>';
   architecture+=this.renderFeatures(this.editorPlan());
  }
  if(this.drawingPoints.length){
   if(this.drawingPreview)architecture+='<line x1="'+this.drawingPoints.at(-1).x*100+'" y1="'+this.drawingPoints.at(-1).z*100+'" x2="'+this.drawingPreview.x*100+'" y2="'+this.drawingPreview.z*100+'" stroke="#0b9878" stroke-width="5" stroke-dasharray="8 4"/>';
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
  if(this.tool==='move')for(const handle of this.svg.querySelectorAll?.('[data-plan-resize]')||[])this.svg.appendChild(handle);
  const measure=this.panel.querySelector('[data-map-measure]');
  if(measure)measure.textContent=(plan?num(plan.w)+' × '+num(plan.d)+' متر · ':scan?num(scan.scanProjection.width)+' × '+num(scan.scanProjection.depth)+' متر · ':'A—B '+num(lengthAB)+' متر · ')+items.length.toLocaleString('fa-IR')+' مدل · '+Math.round(this.zoom*100)+'٪';
  const selected=studio.selected;
  const angle=selected?Math.round(Math.atan2(Math.sin(selected.rotation.y),Math.cos(selected.rotation.y))*180/Math.PI):0;
  this.angleInput.value=String(angle);this.angleInput.disabled=!selected;
  for(const key of ['[data-map-left]','[data-map-right]'])this.panel.querySelector(key).disabled=!selected;
  const edit=this.editorPlan();const arch=edit?.elements.find(el=>el.id===this.selectedArch)||edit?.columns?.find(el=>el.id===this.selectedArch);
  this.panel.querySelector('[data-map-remove]').disabled=!selected&&!arch&&!this.selectedWall;
  const deleteBtn=this.panel.querySelector('[data-plan-delete]');
  deleteBtn.disabled=!selected&&!arch&&!this.selectedWall;
  deleteBtn.textContent=this.selectedWall&&plan?.hiddenWalls?.includes(this.selectedWall)?'↶ بازگرداندن دیوار':this.selectedWall?'× حذف دیوار':'× حذف';
  this.panel.querySelector('[data-map-angle-value]').textContent=angle.toLocaleString('fa-IR')+'°';
  this.panel.querySelector('[data-map-selected]').textContent=arch?(ROOM_SPECS[arch.type]?ROOM_SPECS[arch.type].label+' · '+num(arch.u)+' متر روی دیوار '+arch.wall:'ستون'):
   this.selectedWall?'دیوار '+this.selectedWall+' · برای تغییر ابعاد بکش':
   selected?selected.userData.product.name:'یک آیتم یا دیوار را انتخاب و جابه‌جا کن؛ چرخش مبل با دو انگشت';
 }
}
