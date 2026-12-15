import {supabase,withLiveTimeout} from './chido-cloud.js';
const fields='id,session_id,requester_id,client_id,status,host_client_id,host_message,created_at';
const checked=async query=>{const {data,error}=await withLiveTimeout(query);if(error)throw error;if(!data)throw Error('درخواست نمایش در دسترس نیست.');return data;};
export const requestLiveView=(sessionId,userId,clientId)=>checked(supabase.from('live_view_requests').insert({session_id:sessionId,requester_id:userId,client_id:clientId}).select(fields).single());
export const readLiveViewRequest=id=>checked(supabase.from('live_view_requests').select(fields).eq('id',id).single());
export const changeLiveViewRequest=(id,values,expected)=>{
 let query=supabase.from('live_view_requests').update(values).eq('id',id);
 if(expected)query=query.eq('status',expected);
 return checked(query.select(fields).maybeSingle());
};
export async function pendingHostViews(clientId,expectedUserId=null){
 // One authenticated request, filtered by the actual host account and server clock.
 // A slow or failed second parallel query must not discard pending approvals.
 const {data:auth,error:authError}=await supabase.auth.getSession();
 // A temporary auth service error is not a logout.
 if(authError)throw authError;
 if(!auth?.session?.access_token){const error=new Error('Online session required');error.code='LIVE_AUTH_REQUIRED';throw error;}
 if(expectedUserId&&auth.session.user?.id!==expectedUserId){const error=new Error('Account mismatch');error.code='LIVE_ACCOUNT_MISMATCH';throw error;}
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  const {data,error}=await supabase.rpc('chido_pending_host_views',{p_client_id:clientId}).abortSignal(controller.signal);
  if(error)throw error;
  return data||[];
 }finally{clearTimeout(timer);}
}
export const liveSession=id=>checked(supabase.from('live_sessions').select('id,expires_at').eq('id',id).single());
export async function endHostViews(clientId){const {error}=await withLiveTimeout(supabase.from('live_view_requests').update({status:'ended'}).eq('host_client_id',clientId).in('status',['seen','approved']));if(error)throw error;}
