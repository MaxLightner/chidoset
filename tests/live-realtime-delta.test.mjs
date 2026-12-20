import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneChanges,mergeScenePacket} from '../live-broadcast.js';
const initial={timestamp:1,sceneRevision:1,items:[{id:1,index:2,position:[0,0,0],rotation:0,hidden:false,color:'#eee'}],architecture:{walls:[1],windows:[1]},liveMaterials:[{code:'a'}],floorPose:[1]};
test('motion does not resend scene geometry, walls or material metadata',()=>{
 const moving={...initial,timestamp:2,items:[{...initial.items[0],position:[1,0,0],rotation:2}],floorPose:[2]};
 assert.deepEqual(sceneChanges(initial,moving),{});
 const changes=sceneChanges(initial,{...moving,liveMaterials:[{code:'b'}]});
 assert.deepEqual(Object.keys(changes),['liveMaterials']);
 const patch={timestamp:3,sceneRevision:2,baseRevision:1,changes};
 const merged=mergeScenePacket(initial,patch);
 assert.deepEqual(merged.architecture,initial.architecture);
 assert.deepEqual(merged.liveMaterials,[{code:'b'}]);
 assert.equal(mergeScenePacket(null,patch),null);
 assert.equal(mergeScenePacket({...initial,sceneRevision:3},patch),null);
});
