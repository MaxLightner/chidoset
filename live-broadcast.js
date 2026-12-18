// Approved requests and host client IDs are separately generated UUIDs. The
// paired topic is an unguessable, per-approval capability; no public session ID
// is used as a broadcast address. Permanent snapshots remain protected by RLS.
export function approvedLiveTopic(requestId,hostClientId){
 if(!/^[0-9a-f-]{36}$/i.test(requestId||'')||!/^[0-9a-f-]{36}$/i.test(hostClientId||''))return null;
 return 'chido-view-pose:'+requestId+':'+hostClientId;
}

export function directLiveTopic(sessionId){if(!/^[0-9a-f-]{36}$/i.test(sessionId||''))throw Error('Invalid live session');return 'chido-live:'+sessionId;}

export function directAccountTopic(requestId){if(!/^[0-9a-f-]{36}$/i.test(requestId||''))throw Error('Invalid display request');return 'chido-direct:'+requestId;}
