import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('direct host registers regardless of placement and sends only after consent',()=>{
 const app=read('app.js'),host=read('live-approval-host.js'),html=read('index.html');
 assert.match(app,/new DirectLiveHost/);assert.doesNotMatch(host,/findActiveLiveSession|flushEnded|Date\.now\(\)|expires_at/);
 assert.match(host,/p_role:'device'/);assert.match(host,/this\.active&&this\.sessionId===id/);assert.match(host,/config:\{private:true\}/);
 assert.doesNotMatch(host,/command\(client,'publish'/);assert.match(host,/publishCurrentScene\(\)/);
 assert.ok(html.indexOf('id="liveApprovalCard"')<html.indexOf('id="overlay"'));
 assert.match(host,/overlay.hidden\?document.body:overlay/);assert.match(html,/data-approve>شروع نمایش/);
});
test('dashboard uses direct account consent, guest and QR are disabled',()=>{
 const viewer=read('live-viewer.js'),watch=read('live-watch.js');
 assert.match(viewer,/new DirectLiveWatch/);assert.match(watch,/directAccountTopic\(request\)/);
 assert.match(watch,/config:\{private:true\}/);assert.match(watch,/status!=='approved'/);
 assert.match(watch,/state.publisherClientId===this.approvedHost&&state.liveRequestId===this.sessionId/);
 assert.doesNotMatch(viewer,/createLiveSession|getLiveShareLink|showQr/);
 assert.doesNotMatch(read('live-viewer.html'),/shareQr|لینک مهمان/);
 assert.match(read('guest.html'),/نمایش مهمان غیرفعال است/);
});
