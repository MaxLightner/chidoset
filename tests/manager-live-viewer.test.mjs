import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('manager and seller share authenticated viewer and own-account approval flow',()=>{
 const js=read('live-viewer.js'),dash=read('company.js');
 assert.match(dash,/\['live','نمایش زنده'\]/);
 assert.match(js,/managerEmbed\?member\?\.role==='company_admin'/);
 assert.match(js,/findActiveLiveSession\(member.user.id\)/);
 assert.match(js,/membership:member/);
 assert.match(js,/watch.start\(session.id,member.user.id\)/);
 assert.match(js,/new ApprovedLiveWatch/);
 assert.match(js,/pagehide/);
 assert.match(dash,/frame.dataset.owner===owner/);
});
