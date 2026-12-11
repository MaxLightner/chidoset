import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const code=readFileSync(new URL('../chido-sw.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
function worker(fetcher){
 const handlers={}, cached=new Response('offline',{status:200});
 const self={location:{href:'https://chidoset.ir/chido-sw.js'},addEventListener:(n,fn)=>handlers[n]=fn};
 const context={self,STATIC_VERSION:'test',STATIC_FILES:['index.html','app.js'],assetIdentity:u=>u.includes('/private/')?'asset':null,validRecord:async()=>({cacheName:'private',assetKeys:['asset']}),privateCacheKey:k=>k,URL,Response,AbortSignal,fetch:fetcher,caches:{open:async()=>({match:async()=>cached.clone()})}};
 vm.runInNewContext(code,context);
 return (url,mode='cors')=>{let result;handlers.fetch({request:{url,mode,method:'GET'},respondWith:p=>{result=p;}});return result;};
}
test('app shell and static files prefer a successful network response',async()=>{
 const dispatch=worker(async()=>new Response('online'));
 assert.equal(await (await dispatch('https://chidoset.ir/index.html','navigate')).text(),'online');
 assert.equal(await (await dispatch('https://chidoset.ir/app.js?v=5')).text(),'online');
});
test('504 and network failures fall back to prepared offline shell',async()=>{
 for(const fetcher of [async()=>new Response('gateway',{status:504}),async()=>{throw Error('offline');}]){
  const dispatch=worker(fetcher);
  assert.equal(await (await dispatch('https://chidoset.ir/index.html','navigate')).text(),'offline');
  assert.equal(await (await dispatch('https://chidoset.ir/app.js?v=5')).text(),'offline');
 }
});
test('marketing routes are not intercepted by the app service worker',()=>{
 const dispatch=worker(async()=>new Response('online'));
 assert.equal(dispatch('https://chidoset.ir/','navigate'),undefined);
 assert.equal(dispatch('https://chidoset.ir/website/','navigate'),undefined);
});
test('private prepared assets prefer network and preserve access denials',async()=>{
 const online=worker(async()=>new Response('online'));
 assert.equal(await (await online('https://storage.example/private/a')).text(),'online');
 const down=worker(async()=>new Response('gateway',{status:504}));
 assert.equal(await (await down('https://storage.example/private/a')).text(),'offline');
 const denied=worker(async()=>new Response('denied',{status:403}));
 assert.equal((await denied('https://storage.example/private/a')).status,403);
});
