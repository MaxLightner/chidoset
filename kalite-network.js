// Use the current logged-in session for catalogue reads, without a fresh
// getUser or a clock-based token renewal on every palette opening.
export function createKaliteTransport({baseUrl,apiKey,storedSession,getSession,refreshSession,fetchImpl=fetch}){
 let renewal=null;
 const credentials=async()=>{
  const stored=storedSession();
  if(stored?.access_token&&stored?.user?.id)return stored;
  const {data,error}=await getSession();
  if(error)throw new Error('نشست آنلاین: '+(error.message||'دریافت نشست ناموفق بود'));
  if(!data?.session?.access_token)throw Error('نشست آنلاین در دسترس نیست؛ برای دریافت فایل جدید وارد حساب شو.');
  return data.session;
 };
 const check=(session,userId)=>{
  if(userId&&session?.user?.id!==userId)throw Error('حساب فعال تغییر کرده است.');
  if(!session?.access_token)throw Error('نشست آنلاین معتبر نیست.');
  return session;
 };
 const renew=async failed=>{
  const current=storedSession();
  if(current?.access_token&&current.access_token!==failed.access_token&&current.user?.id===failed.user?.id)return current;
  if(!renewal){
   renewal=(async()=>{
    const {data,error}=await refreshSession(failed.refresh_token?{refresh_token:failed.refresh_token}:undefined);
    if(error||!data?.session?.access_token)throw Error('تمدید نشست آنلاین ناموفق بود'+(error?.message?' ('+error.message+')':'')+'؛ وارد حساب شو.');
    return data.session;
   })().finally(()=>{renewal=null;});
  }
  return renewal;
 };
 async function json(path,{userId,method='GET',body,signal}={}){
  let session=check(await credentials(),userId);
  const send=async chosen=>{
   try{return await fetchImpl(baseUrl+path,{method,headers:{apikey:apiKey,Authorization:'Bearer '+chosen.access_token,Accept:'application/json',...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:signal||(typeof globalThis.AbortSignal?.timeout==='function'?AbortSignal.timeout(15000):undefined)});}
   catch(error){throw Error('ارتباط با سرور کالیته: '+(error?.message||'شبکه در دسترس نیست'));}
  };
  let response=await send(session);
  if(response.status===401){session=check(await renew(session),userId);response=await send(session);}
  const data=await response.json().catch(()=>null);
  if(!response.ok)throw Error('سرور کالیته HTTP '+response.status+(data?.message?' · '+String(data.message).slice(0,160):''));
  if(data===null)throw Error('پاسخ سرور کالیته معتبر نیست.');
  return data;
 }
 return {json,currentUser:()=>storedSession()?.user?.id||null};
}
