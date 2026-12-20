// Approved requests and host client IDs are separately generated UUIDs. The
// paired topic is an unguessable, per-approval capability; no public session ID
// is used as a broadcast address. Permanent snapshots remain protected by RLS.
export function approvedLiveTopic(requestId,hostClientId){
 if(!/^[0-9a-f-]{36}$/i.test(requestId||'')||!/^[0-9a-f-]{36}$/i.test(hostClientId||''))return null;
 return 'chido-view-pose:'+requestId+':'+hostClientId;
}

export function directLiveTopic(sessionId){if(!/^[0-9a-f-]{36}$/i.test(sessionId||''))throw Error('Invalid live session');return 'chido-live:'+sessionId;}

export function directAccountTopic(requestId){if(!/^[0-9a-f-]{36}$/i.test(requestId||''))throw Error('Invalid display request');return 'chido-direct:'+requestId;}

 // Scene data remains on the tablet; the receiver requests a full snapshot after a missed revision.
const transportFields=new Set(['timestamp','publisherClientId','liveRequestId','sceneRevision','baseRevision','changes','floorPose']);
const stable=(key,value)=>{if(typeof value==='string'&&value.includes('/storage/v1/object/sign/')){try{const u=new URL(value);u.searchParams.delete('token');return u.href;}catch{}}return value;};
const sectionKey=(field,value)=>JSON.stringify(field==='items'?(value||[]).map(({position,rotation,hidden,...item})=>item):field==='setControllers'?(value||[]).map(({position,yaw,...item})=>item):value,stable);
export function sceneChanges(previous,next){
 const changes={};for(const [key,value] of Object.entries(next||{}))if(!transportFields.has(key)&&sectionKey(key,previous?.[key])!==sectionKey(key,value))changes[key]=value;return changes;
}
export function mergeScenePacket(previous,packet){
 if(packet?.changes){if(!previous||previous.sceneRevision!==packet.baseRevision)return null;return {...previous,...packet.changes,timestamp:packet.timestamp,publisherClientId:packet.publisherClientId,liveRequestId:packet.liveRequestId,sceneRevision:packet.sceneRevision};}
 if(!Array.isArray(packet?.items))return null;return packet;
}
