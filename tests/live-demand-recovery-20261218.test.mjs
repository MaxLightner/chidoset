import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('viewer persists demand even without websocket; host publishes while demand is fresh',()=>{
 const host=read('live-approval-host.js'),watch=read('live-watch.js');
 assert.match(watch,/live_view_demands'\)\.upsert/);
 assert.match(host,/live_view_demands'\)\.select/);
 assert.match(host,/await this\.readDemand\(session\.id\)/);
 assert.doesNotMatch(host,/if\(!this\.hasDemand\(\)\|\|!this\.connected\)/);
 assert.match(watch,/camera_state,updated_at/);
});
test('waiting snapshots cannot masquerade as app output and old valid packets are accepted',()=>{
 const watch=read('live-watch.js'),viewer=read('live-viewer.js');
 assert.match(watch,/state\.waiting/);
 assert.match(watch,/state\.publisherClientId\|\|'legacy:'/);
 assert.match(viewer,/timestamp:0,waiting:true/);
 assert.match(viewer,/if\(managerEmbed\)wantWatch=true/);
});
test('homepage lets the remembered user resume without clearing the recovery record',()=>{
 const app=read('app.js');
 assert.match(app,/id="resumeLastLayout"/);
 const resume=app.slice(app.indexOf("const resumeButton="),app.indexOf("$('#welcome').onclick",app.indexOf("const resumeButton=")));
 assert.match(resume,/loadSceneRecord\(recovered\)/);
 assert.doesNotMatch(resume,/clearRecovery|clearDraft/);
});

import vm from 'node:vm';
function instantiate(file,name,globals){
 const source=read(file).replace(/^import .*;$/gm,'').replace('export class '+name,'class '+name);
 return vm.runInNewContext(source+'\n'+name,{console,Date,setInterval:()=>0,clearInterval:()=>{},window:{addEventListener(){},removeEventListener(){}},navigator:{onLine:true},crypto:{randomUUID:()=> 'viewer-id'},...globals});
}
test('host sends persisted snapshot when real-time subscription is unavailable',async()=>{
 const published=[];const studio={interactive:true,exportLiveState:()=>({items:[{id:1}]}),cameraSnapshot:()=>({timestamp:Date.now()})};
 const query={select(){return this},eq(){return this},gte(){return this},order(){return this},limit(){return this}};
 const Host=instantiate('live-approval-host.js','DirectLiveHost',{
  supabase:{from:()=>query},directLiveTopic:x=>x,withLiveTimeout:async()=>({data:[{requested_at:new Date().toISOString()}]}),
  publishLiveScene:async(id,state)=>published.push(['scene',id,state]),publishLiveCamera:async(id,state)=>published.push(['camera',id,state])
 });
 const host=new Host({getStudio:()=>studio,getMember:()=>({user:{id:'user'}}),getSession:()=>({id:'session'}),ensureSession:async()=>({id:'session'})});
 host.connect=function(id){this.sessionId=id;this.connected=false};
 await host.poll();assert.equal(published.length,2);assert.equal(published[0][2].items[0].id,1);assert.ok(host.isAllowed('session'));
 host.persistedDemandUntil=0;host.nextPoll=0;host.nextDemandCheck=Date.now()+10000;host.lastSnapshotAt=0;await host.poll();assert.equal(published.length,2);
});
test('watcher requests through database without subscription and rejects waiting packets',async()=>{
 let demand;const query={upsert(value){demand=value;return this}};
 const Watch=instantiate('live-watch.js','DirectLiveWatch',{supabase:{from:()=>query},withLiveTimeout:async()=>({}),recordRuntimeError:()=>{}});
 const watch=Object.create(Watch.prototype);Object.assign(watch,{wanted:true,sessionId:'session',userId:'user',subscribed:false});
 await watch.requestData();assert.equal(demand.session_id,'session');assert.equal(demand.viewer_id,'user');
 assert.equal(watch.acceptPublisher({waiting:true,timestamp:123}),false);
 assert.equal(watch.acceptPublisher({timestamp:123}),true);
});
