import test from 'node:test';
import assert from 'node:assert/strict';
import {LiveMiniMap} from '../minimap.js';
import {defaultRoomPlan,canPlaceRoomElement,findRoomElementPlacement} from '../room-plan.js';

test('TV and kitchen may face each other, on either side; only actual same-wall overlap is rejected',()=>{
 const plan=defaultRoomPlan();
 plan.elements=[{id:'kitchen',type:'kitchen',wall:'west',u:2.9,width:3}];
 const tv=findRoomElementPlacement(plan,{x:3.4,z:0},'tv');
 assert.equal(tv.wall,'east');assert.equal(tv.width,2.2);
 assert.ok(canPlaceRoomElement(plan,{...tv,id:'tv'}).valid);
 plan.elements=[{id:'tv',type:'tv',wall:'west',u:2.9,width:2.2}];
 const kitchen=findRoomElementPlacement(plan,{x:3.4,z:0},'kitchen');
 assert.equal(kitchen.wall,'east');assert.equal(kitchen.width,3);
 assert.ok(canPlaceRoomElement(plan,{...kitchen,id:'kitchen'}).valid);
 plan.elements.push({...kitchen,id:'kitchen'});
 const placed=findRoomElementPlacement(plan,{x:3.4,z:2.3},'door');
 assert.equal(placed.wall,'east');assert.ok(canPlaceRoomElement(plan,{...placed,id:'door'}).valid);
 assert.equal(canPlaceRoomElement(plan,{...kitchen,id:'duplicate'}).valid,false);
});

function fixture(tool='select'){
 const studio={roomPlan:defaultRoomPlan(),items:[],selected:null,architecture:{data:{}},select(m){this.selected=m;}};
 let commits=0,history=0,renders=0;
 const mini=Object.create(LiveMiniMap.prototype);
 const canvas={clientWidth:800,clientHeight:500,getScreenCTM:()=>({a:1}),getBoundingClientRect:()=>({left:20,top:90,width:800,height:500}),setPointerCapture(){},releasePointerCapture(){},setAttribute(){},querySelector:()=>null};
 Object.assign(mini,{expanded:true,tool,svg:canvas,pointers:new Map(),viewport:{left:-5,top:-3,width:10,height:6.25},viewportLock:null,zoom:1,
  selectedArch:null,selectedWall:null,planItems:[],drawingPoints:[],getStudio:()=>studio,point:e=>({x:e.worldX??5,z:e.worldZ??4}),closeNumberPad(){},updateTools(){},checkpoint(){history++;},commitPlan(plan){commits++;studio.roomPlan=plan;return true;},render(){renders++;},requestRender(){renders++;}});
 const e=(id,x,y,worldX=5,worldZ=4,type='pointerdown')=>({pointerId:id,clientX:x,clientY:y,worldX,worldZ,type,preventDefault(){},stopPropagation(){}});
 return {mini,studio,e,counts:()=>({commits,history,renders})};
}
test('pinch begins on free exterior space; lifting one finger continues as pan without undo or scene rebuild',()=>{
 const {mini,e,counts}=fixture();
 mini.start(e(1,100,210));
 assert.equal(mini.gesture.type,'pan');assert.equal(counts().history,0);
 mini.start(e(2,300,210));
 assert.equal(mini.gesture.type,'pinch');
 mini.move(e(2,400,210,5,4,'pointermove'));
 assert.equal(mini.zoom,1.5);assert.ok(mini.viewport.width<10);
 mini.end(e(2,400,210,5,4,'pointerup'));assert.equal(mini.gesture.type,'pan');
 const left=mini.viewport.left;
 mini.move(e(1,150,210,5,4,'pointermove'));assert.ok(mini.viewport.left<left);
 mini.end(e(1,150,210,5,4,'pointerup'));
 assert.equal(mini.pointers.size,0);assert.equal(counts().history,0);assert.equal(counts().commits,0);
});
test('pinch in placement mode never creates an opening; a real tap on the right wall does',()=>{
 const {mini,studio,e,counts}=fixture('kitchen');
 mini.start(e(1,600,250,3.4,0));assert.equal(counts().commits,0);
 mini.start(e(2,450,250));mini.move(e(2,350,250,5,4,'pointermove'));
 assert.ok(mini.zoom>1);
 mini.end(e(2,350,250,5,4,'pointerup'));mini.end(e(1,600,250,3.4,0,'pointerup'));
 assert.equal(counts().history,0);assert.equal(counts().commits,0);
 mini.start(e(3,600,250,3.4,0));assert.equal(counts().commits,0);
 mini.end(e(3,600,250,3.4,0,'pointerup'));
 assert.equal(counts().commits,1);assert.equal(counts().history,1);
 assert.equal(studio.roomPlan.elements[0].wall,'east');assert.equal(mini.tool,'move');
});
