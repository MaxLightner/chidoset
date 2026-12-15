import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('host uses a single server-clock account-scoped poll',async()=>{
 const source=read('live-approval.js');let calls=0;const row={id:'test',status:'requested'};
 const supabase={auth:{getSession:async()=>({data:{session:{access_token:'test-token'}},error:null})},rpc(name,args){calls++;assert.equal(name,'chido_pending_host_views');assert.equal(args.p_client_id,'client');return{abortSignal:async()=>({data:[row],error:null})}}};
 const c={supabase,AbortController,setTimeout,clearTimeout};vm.createContext(c);
 vm.runInContext(source.slice(source.indexOf('export async function pendingHostViews'),source.indexOf('export const liveSession=')).replace('export async','async')+';globalThis.poll=pendingHostViews;',c);
 assert.equal((await c.poll('client'))[0],row);assert.equal(calls,1);
});
test('host approval dialog stays above catalog and the new release references the RPC polling module',()=>{
 assert.match(read('style.css'),/#liveApprovalCard:not\(\[hidden\]\)\{z-index:1100/);
 assert.match(read('app.js'),/live-approval-host\.js\?v=20261215liveauth33/);
 assert.match(read('live-approval-host.js'),/live-approval\.js\?v=20261215liveauth33/);
});

test('a missing online session never sends anonymous approval polling',async()=>{
 const source=read('live-approval.js');let calls=0;
 const supabase={auth:{getSession:async()=>({data:{session:null},error:null})},rpc(){calls++;}};
 const c={supabase,AbortController,setTimeout,clearTimeout};vm.createContext(c);
 vm.runInContext(source.slice(source.indexOf('export async function pendingHostViews'),source.indexOf('export const liveSession=')).replace('export async','async')+';globalThis.poll=pendingHostViews;',c);
 await assert.rejects(c.poll('client'),{code:'LIVE_AUTH_REQUIRED'});assert.equal(calls,0);
});
test('live reauthentication stays in current scene and checks identity before session replacement',()=>{
 const app=read('app.js'),host=read('live-approval-host.js');
 const renew=app.slice(app.indexOf('async function renewLiveSession'),app.indexOf('async function renewLiveSession')+1600);
 assert.ok(renew.indexOf('data.user?.id!==expected.user.id')<renew.indexOf('supabase.auth.setSession'));
 assert.match(host,/showAuthPrompt\(\)/);assert.match(read('index.html'),/data-live-reauth hidden/);
 assert.doesNotMatch(renew,/clearOffline\(|clearDraft\(|location.reload/);
});
