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
 return vm.runInNewContext(source+'\n'+name,{console,Date,setInterval:()=>0,clearInterval:()=>{},document:{querySelector:()=>null},window:{addEventListener(){},removeEventListener(){}},navigator:{onLine:true},crypto:{randomUUID:()=> 'tablet-1'},...globals});
}
test('host never publishes before consent; approved snapshots survive unavailable websocket',async()=>{
 const published=[];
 const studio={interactive:true,exportLiveState:()=>({items:[{id:1}]}),cameraSnapshot:()=>({timestamp:Date.now()})};
 let row={id:'request',requester_id:'user',status:'requested',host_client_id:null,created_at:new Date().toISOString()};
 const query={select(){return this},eq(){return this},is(){return this},in(){return this},order(){return this},update(values){this.values=values;return this},maybeSingle(){return this}};
 const Host=instantiate('live-approval-host.js','DirectLiveHost',{
  supabase:{from:()=>query},directLiveTopic:x=>x,withLiveTimeout:async q=>{if(q.values){row={...row,...q.values};delete q.values;return {data:{id:row.id}};}return {data:[row]};},
  publishLiveScene:async(id,state)=>published.push(['scene',id,state]),publishLiveCamera:async(id,state)=>published.push(['camera',id,state])
 });
 const host=new Host({getStudio:()=>studio,getMember:()=>({user:{id:'user'}}),ensureSession:async()=>({id:'session'})});
 host.connect=function(id){this.sessionId=id;this.connected=false};
 await host.poll();assert.equal(published.length,0);assert.equal(host.pending.id,'request');assert.equal(host.isAllowed('session'),false);
 await host.approve();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(row.status,'approved');assert.equal(row.host_client_id,'tablet-1');assert.equal(published.length,2);assert.equal(published[0][2].publisherClientId,'tablet-1');
 assert.ok(host.isAllowed('session'));
 row={...row,status:'ended'};host.nextPoll=0;host.lastSnapshotAt=0;await host.poll();
 assert.equal(published.length,2);assert.equal(host.isAllowed('session'),false);
});
test('viewer only accepts the selected approved tablet and never accepts initial placeholders',()=>{
 const Watch=instantiate('live-watch.js','DirectLiveWatch',{});
 const watch=Object.create(Watch.prototype);Object.assign(watch,{wanted:true,approvedHost:null,ended:false});
 const packet={timestamp:123,publisherClientId:'tablet-1'};
 assert.equal(watch.acceptPublisher(packet),false);
 watch.approvedHost='tablet-1';
 assert.equal(watch.acceptPublisher({...packet,waiting:true}),false);
 assert.equal(watch.acceptPublisher({...packet,publisherClientId:'tablet-2'}),false);
 assert.equal(watch.acceptPublisher(packet),true);
 watch.ended=true;assert.equal(watch.acceptPublisher(packet),false);
});
test('requests are scoped to the signed-in user and specific session; manager does not auto-start',()=>{
 const host=read('live-approval-host.js'),watch=read('live-watch.js'),viewer=read('live-viewer.js'),app=read('app.js');
 assert.match(watch,/insert\(\{session_id:sessionId,requester_id:userId,client_id:clientId\}\)/);
 assert.match(host,/\.eq\('session_id',id\)\.eq\('status','requested'\)\.is\('host_client_id',null\)/);
 assert.match(host,/this\.owner===this\.getMember\(\)\?\.user\?\.id/);
 assert.match(app,/findActiveLiveSession\(member\.user\.id\)/);
 assert.match(app,/sceneState:\{timestamp:0,waiting:true/);
 assert.doesNotMatch(viewer,/if\(managerEmbed\)wantWatch=true/);
});
