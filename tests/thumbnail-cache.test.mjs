import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('product thumbnails use CORS for offline cache and renew only failed signed image links',()=>{
 const app=read('app.js'),cloud=read('chido-cloud.js');
 assert.match(app,/crossorigin="anonymous" data-chido-thumbnail/);
 assert.match(app,/renewProductThumbnail\(url\)/);
 assert.match(cloud,/signCatalogAssets\(\[path\],\{strict:true\}\)/);
 assert.match(read('offline-ui.js'),/loadCompanySets\(current.company_id,\{register:false,includeGeneral:true\}\)/);
});
