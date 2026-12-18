import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('homepage lets the remembered user resume without clearing the recovery record',()=>{
 const app=read('app.js');
 assert.match(app,/id="resumeLastLayout"/);
 const resume=app.slice(app.indexOf("const resumeButton="),app.indexOf("$('#welcome').onclick",app.indexOf("const resumeButton=")));
 assert.match(resume,/loadSceneRecord\(recovered\)/);
 assert.doesNotMatch(resume,/clearRecovery|clearDraft/);
});

function instantiate(file,name,globals){
 const source=read(file).replace(/^import .*;$/gm,'').replace('export class '+name,'class '+name);
 return vm.runInNewContext(source+'\n'+name,{console,Date,performance,setInterval:()=>0,clearInterval:()=>{},document:{querySelector:()=>null},window:{addEventListener(){},removeEventListener(){}},navigator:{onLine:true},crypto:{randomUUID:()=> 'tablet-1'},...globals});
}
test('request visible at home, approval precedes sending, and offline/reconnect preserves consent',async()=>{
 let row={active:true,status:'requested',request_id:'request',device_client:'tablet-1'},actions=[],published=[];
 let studio;
 const navigator={onLine:true};
 const Host=instantiate('live-approval-host.js','DirectLiveHost',{
  navigator,directAccountTopic:x=>x,
  supabase:{rpc:(name,args)=>args,channel:()=>({subscribe(){},send:async()=>{}}),removeChannel:async()=>{}},
  withLiveTimeout:async args=>{
   actions.push(args.p_action);
   if(args.p_action==='approve')row={...row,status:'approved'};
   if(args.p_action==='publish')published.push(args.p_scene);
   return {data:row};
  }
 });
 const host=new Host({getStudio:()=>studio,getMember:()=>({user:{id:'user'}})});
 await host.poll();assert.equal(host.pending,'request');assert.equal(host.isAllowed('request'),false);assert.equal(published.length,0);
 await host.approve();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(row.status,'approved');assert.equal(published.length,0);
 studio={interactive:true,exportLiveState:()=>({items:[{id:1}]}),cameraSnapshot:()=>({})};
 host.nextPoll=0;await host.poll();assert.equal(host.isAllowed('request'),true);assert.equal(published.length,1);
 assert.equal(published[0].liveRequestId,'request');
 navigator.onLine=false;host.nextPoll=0;await host.poll();assert.equal(host.active,true);
 navigator.onLine=true;host.nextPoll=0;host.lastSnapshotAt=0;await host.poll();assert.equal(published.length,2);assert.equal(actions.filter(a=>a==='register').length,1);
 row={active:false,status:'superseded'};host.nextPoll=0;await host.poll();assert.equal(host.active,false);assert.equal(host.superseded,true);
});
test('viewer only accepts current request and approved device packets',()=>{
 const Watch=instantiate('live-watch.js','DirectLiveWatch',{});
 const watch=Object.create(Watch.prototype);Object.assign(watch,{wanted:true,approvedHost:null,ended:false,sessionId:'request'});
 const packet={timestamp:123,publisherClientId:'tablet-1',liveRequestId:'request'};
 assert.equal(watch.acceptPublisher(packet),false);watch.approvedHost='tablet-1';
 assert.equal(watch.acceptPublisher({...packet,waiting:true}),false);
 assert.equal(watch.acceptPublisher({...packet,publisherClientId:'tablet-2'}),false);
 assert.equal(watch.acceptPublisher({...packet,liveRequestId:'old-request'}),false);
 assert.equal(watch.acceptPublisher(packet),true);watch.ended=true;assert.equal(watch.acceptPublisher(packet),false);
});
test('registration and polling do not depend on device time or legacy sessions',()=>{
 const host=read('live-approval-host.js'),watch=read('live-watch.js'),viewer=read('live-viewer.js'),app=read('app.js');
 assert.doesNotMatch(host,/ensureSession|flushEnded|Date\.parse|expiresAt/);
 assert.doesNotMatch(watch,/live_view_requests|created_at|requestSeenAt|expiresAt/);
 assert.doesNotMatch(app,/findActiveLiveSession|createLiveSession|getLiveShareLink/);
 assert.match(host,/this\.registered\?'status':'register'/);
 assert.match(viewer,/await watch.register\(member.user.id\)/);
 assert.match(viewer,/await watch.start\(member.user.id\)/);
});
