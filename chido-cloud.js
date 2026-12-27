import {authStorage} from './auth-storage.js';
import {createKaliteTransport} from './kalite-network.js';
import {configureTelemetry} from './telemetry.js';
import { createClient } from './vendor/supabase-js-2.119.0.mjs';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, CHIDO_API_URL } from './backend-config.js';
import {registerCloudProducts,getCloudProduct} from './cloud-product-registry.js';

// One authentication client per account storage namespace, even across module URL aliases.
const demoMode=globalThis.location?.pathname.replace(/\/$/,'')==='/demo';
const cloudStorageKey=demoMode?'chido-public-demo-auth':globalThis.location?.pathname.endsWith('/guest.html')?'chido-guest-auth-v1':'chido-auth-v1';
const cloudClientKey=Symbol.for('chido.supabase.client:'+SUPABASE_URL+':'+cloudStorageKey);
export const supabase = globalThis[cloudClientKey] ??= createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: !demoMode,
    storage: demoMode?undefined:authStorage('chido-auth-v1'),
    autoRefreshToken: !demoMode,
    detectSessionInUrl: false,
    // Opening a guest link must not replace the manager/showroom session.
    storageKey: cloudStorageKey
  }
});

function storedCloudSession(){
 try{const raw=authStorage('chido-auth-v1').getItem(cloudStorageKey);if(!raw)return null;const value=JSON.parse(raw);return value?.currentSession||value?.session||value;}catch{return null;}
}
const kaliteTransport=createKaliteTransport({
 baseUrl:SUPABASE_URL,apiKey:SUPABASE_PUBLISHABLE_KEY,storedSession:storedCloudSession,
 getSession:()=>supabase.auth.getSession(),refreshSession:session=>supabase.auth.refreshSession(session)
});
// The existing signed 30-day device grant is the app's offline sign-in.
// Use it for the narrowly scoped Kalite endpoint, without requiring a second login.
async function validKaliteLease(membership=null){
 if(cloudStorageKey!=='chido-auth-v1')return null;
 const {validRecord,getDevice,ownerKey}=await import('./offline-store.js?v=20261214sync28');
 const record=await validRecord(undefined,getDevice());
 if(!record||membership&&record.owner!==ownerKey(membership))return null;
 const online=storedCloudSession()?.user?.id;
 if(online&&online!==record.lease.membership.user.id)return null;
 return record;
}
async function kaliteLeaseRequest(record,action,extra={}){
 const response=await fetch(SUPABASE_URL+'/functions/v1/chido-kalite',{
  method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
  body:JSON.stringify({action,device:record.device,payload:record.grant.payload,signature:record.grant.signature,...extra}),
  cache:'no-store',signal:typeof globalThis.AbortSignal?.timeout==='function'?AbortSignal.timeout(20000):undefined
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data)throw Error(data?.error||'سرویس دریافت کالیته HTTP '+response.status);
 return data;
}
// Direct display is scoped to the already signed-in device, including offline
// membership. The server validates the signed grant and current account access.
export const storedLiveSession=storedCloudSession;
export async function deviceLiveLeaseCommand(member,client,action,request,scene,camera){
 if(!member?.user?.id)throw Object.assign(Error('حساب دستگاه در دسترس نیست.'),{authExpired:true});
 const {readRecord,getDevice,ownerKey}=await import('./offline-store.js?v=20261214sync28');
 const record=await readRecord();
 // Do not evaluate a display request or the lease using the tablet clock.
 // The signed grant is verified against the server clock by the Edge Function.
 if(!record?.grant?.payload||!record?.grant?.signature||record.owner!==ownerKey(member)||record.device!==getDevice())throw Object.assign(Error('مجوز حساب دستگاه در دسترس نیست.'),{authExpired:true});
 const online=storedCloudSession()?.user?.id;
 if(online&&online!==member.user.id)throw Object.assign(Error('حساب فعال تغییر کرده است.'),{authExpired:true});
 const response=await fetch(SUPABASE_URL+'/functions/v1/chido-live-device',{
  method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
  body:JSON.stringify({device:record.device,payload:record.grant.payload,signature:record.grant.signature,action,client,request,scene,camera}),
  cache:'no-store',signal:typeof globalThis.AbortSignal?.timeout==='function'?AbortSignal.timeout(15000):undefined
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data)throw Object.assign(Error(data?.error||'ارتباط نمایش دستگاه HTTP '+response.status),{authExpired:response.status===401||response.status===403});
 return data;
}
// Model URLs are transport only. Renew using the device's existing signed lease,
 // or the authenticated session when a lease has not yet been prepared.
export async function signModelAsset(path){
 if(demoMode)return (await import('./demo-client.js')).demoSignPath(path);
 if(typeof path!=='string'||!path.startsWith('models/')||!path.toLowerCase().endsWith('.glb')||path.includes('..')||path.includes('\\'))throw Error('مسیر مدل معتبر نیست.');
 const record=await validKaliteLease();
 let data;
 if(record){
  const response=await fetch(SUPABASE_URL+'/functions/v1/chido-model-assets',{method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({action:'asset',path,device:record.device,payload:record.grant.payload,signature:record.grant.signature}),cache:'no-store',signal:typeof globalThis.AbortSignal?.timeout==='function'?AbortSignal.timeout(20000):undefined});
  data=await response.json().catch(()=>null);
  if(!response.ok)throw Error(data?.error||'دریافت لینک مدل ناموفق بود ('+response.status+')');
 }else{
  data=await kaliteTransport.json('/storage/v1/object/sign/chido-assets/'+path.split('/').map(encodeURIComponent).join('/'),{method:'POST',body:{expiresIn:300}});
 }
 const value=data?.signedURL||data?.signedUrl;if(!value)throw Error('لینک فایل مدل دریافت نشد.');
 const url=new URL(value.startsWith('/object/')?'/storage/v1'+value:value.startsWith('object/')?'/storage/v1/'+value:value,SUPABASE_URL);
 if(url.origin!==new URL(SUPABASE_URL).origin||decodeURIComponent(url.pathname)!=='/storage/v1/object/sign/chido-assets/'+path||!url.searchParams.has('token'))throw Error('لینک فایل مدل معتبر نیست.');
 return url.href;
}
// Sign exactly the registered, account-authorized material asset.
export async function signKaliteAsset(path){
 if(demoMode)return (await import('./demo-client.js')).demoSignPath(path);
 if(typeof path!=='string'||!path.startsWith('materials/')||path.includes('..'))throw Error('مسیر کالیته معتبر نیست.');
 const lease=await validKaliteLease();
 const data=lease?await kaliteLeaseRequest(lease,'asset',{path}):await kaliteTransport.json('/storage/v1/object/sign/chido-assets/'+path.split('/').map(encodeURIComponent).join('/'),{method:'POST',body:{expiresIn:3600}});
 const value=data.signedURL||data.signedUrl;if(!value)throw Error('لینک فایل کالیته دریافت نشد.');
 const url=new URL(value.startsWith('/object/')?'/storage/v1'+value:value.startsWith('object/')?'/storage/v1/'+value:value,SUPABASE_URL);
 if(url.origin!==new URL(SUPABASE_URL).origin||url.pathname!=='/storage/v1/object/sign/chido-assets/'+path.split('/').map(encodeURIComponent).join('/'))throw Error('لینک فایل کالیته معتبر نیست.');
 return url.href;
}

async function api(path, { body, token, method = 'POST' } = {}) {
  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(CHIDO_API_URL + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'ارتباط با سرویس چیدو برقرار نشد.');
  return data;
}

export async function activateBranch(code, deviceLabel = 'Showroom tablet') {
  const result = await api('/activate', { body: { code, expected_role: 'branch', device_label: deviceLabel } });
  if (!result.token_hash) throw new Error(result.message || 'کد فعال‌سازی شعبه پذیرفته نشد.');
  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: result.token_hash,
    type: result.verification_type || 'magiclink'
  });
  if (error) throw error;
  return getMembership();
}

export async function activateCompanyAdmin(code, email, password) {
  return api('/activate', { body: { code, expected_role: 'company_admin', email, password } });
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw error;
  return getMembership();
}

export async function signInShowroom(username,password){
 const response=await fetch(SUPABASE_URL+'/functions/v1/chido-company/showroom/login',{method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({username,password})});
 const result=await response.json().catch(()=>({}));if(!response.ok||!result.session)throw Error(result.error||'ورود نمایشگاه انجام نشد.');
 const {error}=await supabase.auth.setSession(result.session);if(error)throw error;
 const membership=await getMembership();if(!membership||membership.role!=='branch'){await supabase.auth.signOut({scope:'local'});throw Error('دسترسی نمایشگاه فعال نیست.');}return membership;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut({scope:'local'});
  if (error) throw error;
}

export async function getMembership({offlineAware=false}={}) {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError && offlineAware && (userError.name==='AuthRetryableFetchError'||userError.status===0||userError.status>=500||/fetch|network|timeout/i.test(userError.message||''))) throw userError;
  if (userError || !userData?.user) return null;
  const { data, error } = await supabase
    .from('company_memberships')
    .select('id,company_id,branch_id,role,status,display_name,companies(name,slug,code,status,max_layouts_per_set,max_colorways_per_set)')
    .eq('user_id', userData.user.id)
    .eq('status', 'active')
    .maybeSingle();
  if (error) throw error;
  if (!data || data.companies?.status !== 'active') return null;
  return { ...data, user: userData.user, company: data.companies };
}

export async function loadCompanySets(companyId,{register=true,sign=true,includeGeneral=false}={}) {
  const companyIds=[companyId];let generalId=null;
  if(includeGeneral){const {data:general,error}=await supabase.from('companies').select('id').eq('code','GEN').maybeSingle();if(error)throw error;generalId=general?.id||null;if(generalId&&!companyIds.includes(generalId))companyIds.push(generalId);}
  const {isSetMember}=await import('./cloud-product-registry.js');
  const { data, error } = await supabase
    .from('sets')
    .select('id,company_id,name,category,description,created_at,set_products(sort_order,products(id,company_id,product_code,catalog_index,name,category,asset_path,thumbnail_path,live_glb_path,live_thumb_path,glb_hash,size_m,metadata,status,active)),layouts(id,name,room,template_kind,capacity,scene_state,status,scope_company_id),colorways(id,name,material_map,status)')
    .in('company_id', companyIds)
    .eq('status', 'published')
    .order('created_at', { ascending: true });
  if (error) throw error;
  const allProducts=(data||[]).flatMap(s=>(s.set_products||[]).map(x=>x.products).filter(p=>p&&isSetMember(p)));
  if(sign){const resolve=await signCatalogAssets(allProducts.flatMap(p=>[p.live_glb_path||p.asset_path,p.live_thumb_path,p.thumbnail_path]));
  for(const p of allProducts){p.asset_url=resolve(p.live_glb_path||p.asset_path);p.thumbnail_url=resolve(p.live_thumb_path)||resolve(p.thumbnail_path);p.signed_at=Date.now();}}
  if(register)registerCloudProducts(allProducts);
  if(register)for(const s of data||[])for(const layout of s.layouts||[])if(layout.scene_state?.cloudProducts)layout.scene_state.cloudProducts=layout.scene_state.cloudProducts.map(p=>getCloudProduct(p.catalog_index)||p);
  return (data || []).map(set => ({
    ...set,catalog_scope:generalId&&set.company_id===generalId?'general':'company',
    products: (set.set_products || []).map(item => item.products).filter(p=>p&&isSetMember(p)).sort((a, b) => {
      const left = set.set_products.find(x => x.products?.id === a.id)?.sort_order ?? 0;
      const right = set.set_products.find(x => x.products?.id === b.id)?.sort_order ?? 0;
      return left - right;
    }),
    layouts: (set.layouts || []).filter(item => item.status === 'published'),
    colorways: (set.colorways || []).filter(item => item.status === 'published')
  })).filter(set=>set.products.length>0);
}

// The demo showroom has a shared, independently managed model library.
// New assets become available on the next catalog refresh, without rebuilding the app.
export async function loadDemoLibrary(membership) {
  if (membership?.company?.slug !== 'chido-demo-20261106') return [];
  const {data,error}=await supabase.from('products')
    .select('id,catalog_index,name,asset_path,thumbnail_path,size_m,metadata,active')
    .eq('active',true).order('catalog_index');
  if(error)throw error;
  const prefix='storage://chido-assets/';
  const paths=[...new Set((data||[]).flatMap(p=>[p.asset_path,p.thumbnail_path])
    .filter(p=>p?.startsWith(prefix)).map(p=>p.slice(prefix.length)))];
  const signed=new Map();
  if(paths.length){
    const result=await supabase.storage.from('chido-assets').createSignedUrls(paths,3600);
    if(result.error)throw result.error;
    for(const row of result.data||[])if(row.signedUrl)signed.set(row.path,row.signedUrl);
  }
  const records=(data||[]).map(p=>({...p,
    asset_url:p.asset_path?.startsWith(prefix)?signed.get(p.asset_path.slice(prefix.length))||'':'',
    thumbnail_url:p.thumbnail_path?.startsWith(prefix)?signed.get(p.thumbnail_path.slice(prefix.length))||'':'',
    signed_at:Date.now()
  }));
  registerCloudProducts(records);
  return records.filter(p=>p.catalog_index<32||p.asset_url);
}

export async function saveOfficialLayout({ setId, layoutId = null, clientId = null, name, room, templateKind, capacity, sceneState }) {
  const membership = await getMembership();
  if (!membership || membership.role !== 'company_admin') throw new Error('ذخیره چیدمان رسمی فقط برای مدیر شرکت فعال است.');
  const { data: set, error: setError } = await supabase
    .from('sets')
    .select('id,company_id,companies(code,max_layouts_per_set)')
    .eq('id', setId)
    .single();
  if (setError) throw setError;
  const scope=set.company_id===membership.company_id?null:(set.companies?.code==='GEN'?membership.company_id:null);
  if(set.company_id!==membership.company_id&&!scope)throw Error('دسترسی به این ست مجاز نیست.');
  if(clientId&&!layoutId){const {data:existing,error}=await supabase.from('layouts').select('*').eq('set_id',setId).eq('id',clientId).maybeSingle();if(error)throw error;if(existing){if(existing.status!=='published')throw Error('این مورد دیگر منتشر نیست.');return existing;}}
  const limit = (scope?membership.company?.max_layouts_per_set:set.companies?.max_layouts_per_set) ?? 3;
  if (!layoutId) {
    const countQuery=supabase.from('layouts').select('id',{count:'exact',head:true}).eq('set_id',setId).neq('status','archived');
    const {count,error:countError}=await (scope?countQuery.eq('scope_company_id',scope):countQuery.is('scope_company_id',null));
    if (countError) throw countError;
    if (count >= limit) throw new Error('ظرفیت چیدمان‌های رسمی این ست تکمیل شده است؛ یک چیدمان قبلی را به‌روزرسانی کن.');
  }
  const row = {
    set_id: setId,
    scope_company_id: scope,
    name: name.trim(),
    room,
    template_kind: templateKind || 'empty',
    capacity: sceneState?.setPresetVersion>=3 ? sceneState.items.length : Number(capacity) || 5,
    scene_state: sceneState,
    status: 'published',
    updated_at: new Date().toISOString()
  };
  if (layoutId) {
    const { data, error } = await supabase.from('layouts').update(row).eq('id', layoutId).eq('set_id',setId).select().single();
    if (error) throw error;
    void logActivity(membership, 'official_layout_updated', { set_id: setId, layout_id: data.id }).catch(()=>{});
    return data;
  }
  const { data, error } = await supabase
    .from('layouts')
    .insert({ ...row, ...(clientId?{id:clientId}:{}), created_by: membership.user.id })
    .select()
    .single();
  if (error) throw error;
  void logActivity(membership, 'official_layout_created', { set_id: setId, layout_id: data.id }).catch(()=>{});
  return data;
}

export async function saveOfficialColorway({ setId, colorwayId = null, clientId = null, name, materialMap }) {
  const membership = await getMembership();
  if (!membership || membership.role !== 'company_admin') throw new Error('ذخیره رنگ‌بندی رسمی فقط برای مدیر شرکت فعال است.');
  const { data: set, error: setError } = await supabase
    .from('sets')
    .select('id,company_id,companies(max_colorways_per_set)')
    .eq('id', setId)
    .single();
  if (setError) throw setError;
  if(set.company_id!==membership.company_id)throw Error('دسترسی به این ست مجاز نیست.');
  if(clientId&&!colorwayId){const {data:existing,error}=await supabase.from('colorways').select('*').eq('set_id',setId).eq('id',clientId).maybeSingle();if(error)throw error;if(existing){if(existing.status!=='published')throw Error('این مورد دیگر منتشر نیست.');return existing;}}
  const limit = set.companies?.max_colorways_per_set ?? 5;
  if (!colorwayId) {
    const { count, error: countError } = await supabase
      .from('colorways')
      .select('id', { count: 'exact', head: true })
      .eq('set_id', setId)
      .neq('status', 'archived');
    if (countError) throw countError;
    if (count >= limit) throw new Error('ظرفیت رنگ‌بندی‌های رسمی این ست تکمیل شده است؛ یک رنگ‌بندی قبلی را به‌روزرسانی کن.');
  }
  const row = { set_id: setId, name: name.trim(), material_map: materialMap, status: 'published', updated_at: new Date().toISOString() };
  if (colorwayId) {
    const { data, error } = await supabase.from('colorways').update(row).eq('id', colorwayId).select().single();
    if (error) throw error;
    void logActivity(membership, 'official_colorway_updated', { set_id: setId, colorway_id: data.id }).catch(()=>{});
    return data;
  }
  const { data, error } = await supabase
    .from('colorways')
    .insert({ ...row, ...(clientId?{id:clientId}:{}), created_by: membership.user.id })
    .select()
    .single();
  if (error) throw error;
  void logActivity(membership, 'official_colorway_created', { set_id: setId, colorway_id: data.id }).catch(()=>{});
  return data;
}

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export async function createLiveSession({ sceneState, cameraState, branchId = null, membership: cachedMembership = null }) {
  const membership = cachedMembership || await getMembership();
  if (!membership) throw new Error('برای شروع نمایش زنده باید وارد چیدو شوی.');
  let selectedBranch = branchId || membership.branch_id;
  if (!selectedBranch && membership.role === 'company_admin') {
    const { data: branches, error: branchError } = await supabase
      .from('branches')
      .select('id')
      .eq('company_id', membership.company_id)
      .eq('status', 'active')
      .order('created_at', { ascending: true })
      .limit(1);
    if (branchError) throw branchError;
    selectedBranch = branches?.[0]?.id || null;
  }
  if (!selectedBranch) throw new Error('برای این شرکت هنوز شعبه فعالی ثبت نشده است.');
  const rawToken = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
  const tokenHash = await sha256(rawToken);
  const expiresAt = new Date(Date.now() + 45 * 60 * 1000).toISOString();

  const { data: session, error: sessionError } = await withLiveTimeout(supabase
    .from('live_sessions')
    .insert({
      company_id: membership.company_id,
      branch_id: selectedBranch,
      host_user_id: membership.user.id,
      guest_token_hash: tokenHash,
      expires_at: expiresAt
    })
    .select('id,expires_at')
    .single());
  if (sessionError) throw sessionError;

  const { error: sceneError } = await withLiveTimeout(supabase.from('live_session_scenes').insert({
    session_id: session.id,
    scene_state: sceneState,
    updated_at: new Date().toISOString()
  }));
  const { error: cameraError } = await withLiveTimeout(supabase.from('live_session_cameras').insert({
    session_id: session.id,
    camera_state: cameraState,
    updated_at: new Date().toISOString()
  }));

  if (sceneError || cameraError) {
    await supabase.from('live_sessions').update({ revoked_at: new Date().toISOString() }).eq('id', session.id);
    throw sceneError || cameraError;
  }

  const guestUrl = new URL('guest.html', window.location.href);
  guestUrl.search = '?token=' + encodeURIComponent(rawToken);
  guestUrl.searchParams.set('v','0.16.1');
  return { id: session.id, token: rawToken, expiresAt: session.expires_at, url: guestUrl.toString() };
}

export async function findActiveLiveSession(knownUserId=null) {
  const userId=knownUserId||(await getMembership())?.user.id;
  if(!userId)return null;
  const { data, error } = await withLiveTimeout(supabase.from('live_sessions')
    .select('id,expires_at,created_at')
    .eq('host_user_id', userId)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false }).limit(1).maybeSingle());
  if (error) throw error;
  return data ? { id: data.id, expiresAt: data.expires_at } : null;
}

export async function getLiveShareLink(sessionId) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('برای دریافت لینک نمایش وارد حساب شو.');
  const result = await api('/live/link', { body: { session_id: sessionId }, token: session.access_token });
  const guestUrl = new URL('guest.html', window.location.href);
  guestUrl.search = '?token=' + encodeURIComponent(result.token);
  guestUrl.searchParams.set('v','0.16.1');
  return guestUrl.toString();
}

export async function withLiveTimeout(query){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
 try{return await query.abortSignal(controller.signal);}finally{clearTimeout(timer);}
}
async function updateLiveRow(table,sessionId,field,state){
 const {data,error}=await withLiveTimeout(supabase.from(table).update({[field]:state,updated_at:new Date().toISOString()}).eq('session_id',sessionId).select('session_id').maybeSingle());
 if(error)throw error;if(!data)throw Error('نشست نمایش فعال نیست یا به این حساب تعلق ندارد.');
}
export const publishLiveScene=(sessionId,state)=>updateLiveRow('live_session_scenes',sessionId,'scene_state',state);
export const publishLiveCamera=(sessionId,state)=>updateLiveRow('live_session_cameras',sessionId,'camera_state',state);

export async function stopLiveSession(sessionId) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('نشست مدیر معتبر نیست.');
  return api('/live/revoke', { body: { session_id: sessionId }, token: session.access_token });
}

export async function getCompanyDashboard(membership) {
  if (!membership || membership.role !== 'company_admin') throw new Error('این داشبورد برای مدیر شرکت است.');
  const [branches, subscription, sets, activity] = await Promise.all([
    supabase.from('branches').select('id,name,slug,status,created_at').eq('company_id', membership.company_id).order('created_at'),
    supabase.from('subscriptions').select('plan_code,status,starts_at,ends_at').eq('company_id', membership.company_id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('sets').select('id,name,status,layouts(id),colorways(id),set_products(product_id)').eq('company_id', membership.company_id),
    supabase.from('activity_events').select('id,event_type,payload,created_at').eq('company_id', membership.company_id).order('created_at', { ascending: false }).limit(12)
  ]);
  for (const result of [branches, subscription, sets, activity]) if (result.error) throw result.error;
  return {
    branches: branches.data || [],
    subscription: subscription.data || null,
    sets: sets.data || [],
    activity: activity.data || []
  };
}

export async function requestCompanyAccess(values) {
  const { error } = await supabase.from('company_access_requests').insert({
    contact_name: values.contact_name.trim(),
    company_name: values.company_name.trim(),
    email: values.email.trim().toLowerCase(),
    phone: (values.phone || '').trim(),
    message: (values.message || '').trim()
  });
  if (error) throw error;
}

export async function logActivity(membership, eventType, payload = {}) {
  if (!membership) return;
  const { error } = await supabase.from('activity_events').insert({
    company_id: membership.company_id,
    branch_id: membership.branch_id,
    user_id: membership.user.id,
    event_type: eventType,
    payload
  });
  if (error) console.warn('Chido activity event failed', error.message);
}

export async function updateDeviceHeartbeat(membership) {
  if (!membership || membership.role !== 'branch') return;
  const { error } = await supabase
    .from('branch_devices')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('user_id', membership.user.id)
    .eq('branch_id', membership.branch_id);
  if (error) console.warn('Chido heartbeat failed', error.message);
}

export async function getApiHealth() {
  return api('/health', { method: 'GET' });
}

export async function guestStatus(token) {
  const response = await fetch(CHIDO_API_URL + '/guest/status?token=' + encodeURIComponent(token), {
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'بررسی وضعیت نمایش انجام نشد.');
  return data.active === true;
}

export async function authenticateGuest(token) {
  const result = await api('/guest/auth', { body: { token } });
  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: result.token_hash,
    type: result.verification_type || 'magiclink'
  });
  if (error) throw error;
  return { sessionId: result.session_id, expiresAt: result.expires_at, user: data.user };
}

export async function requestOfficialLayout({ setId, description }) {
  const membership = await getMembership();
  if (!membership || membership.role !== 'branch') throw new Error('ثبت درخواست از حساب نمایشگاه انجام می‌شود.');
  const { error } = await supabase.from('layout_requests').insert({
    company_id: membership.company_id,
    branch_id: membership.branch_id,
    set_id: setId,
    requested_by: membership.user.id,
    description: description.trim()
  });
  if (error) throw error;
  await logActivity(membership, 'layout_request_created', { set_id: setId });
}

export async function archiveOfficialLayout(layoutId) {
  const membership = await getMembership();
  if (!membership || membership.role !== 'company_admin') throw new Error('آرشیو چیدمان رسمی فقط برای مدیر شرکت فعال است.');
  const { data, error } = await supabase.from('layouts')
    .update({ status: 'archived', updated_at: new Date().toISOString() })
    .eq('id', layoutId).select('id,set_id').single();
  if (error) throw error;
  await logActivity(membership, 'official_layout_archived', { set_id: data.set_id, layout_id: data.id });
  return data;
}

export async function archiveOfficialColorway(colorwayId) {
  const membership = await getMembership();
  if (!membership || membership.role !== 'company_admin') throw new Error('آرشیو رنگ‌بندی رسمی فقط برای مدیر شرکت فعال است.');
  const { data, error } = await supabase.from('colorways')
    .update({ status: 'archived', updated_at: new Date().toISOString() })
    .eq('id', colorwayId).select('id,set_id').single();
  if (error) throw error;
  await logActivity(membership, 'official_colorway_archived', { set_id: data.set_id, colorway_id: data.id });
  return data;
}

function telemetrySession(session){configureTelemetry(session?{userId:session.user.id,token:session.access_token,url:SUPABASE_URL+'/functions/v1/chido-metrics',key:SUPABASE_PUBLISHABLE_KEY,client:(location.pathname.endsWith('/guest.html')?'guest':location.pathname.endsWith('/company-studio.html')?'studio':location.pathname.endsWith('/company.html')?'company':'app')}:null);}
const telemetryKey=Symbol.for('chido.supabase.telemetry:'+cloudStorageKey);
if(!globalThis[telemetryKey]){globalThis[telemetryKey]=true;supabase.auth.onAuthStateChange((_event,session)=>telemetrySession(session));}


// Keep Storage private and sign only the current showroom's catalogue.
const assetPath = value => typeof value === 'string' ? value.replace(/^storage:\/\/chido-assets\//,'') : '';
const bundledAsset = path => /^assets\/(chido|library)\//.test(path);
const visibleSwatches = family => (family.material_swatches||[]).filter(sw=>sw.active!==false&&!sw.deleted_at);
const familyFields = 'id,code,name,kind,scope,owner_company_id,group_name,manufacturer,normal_path,roughness_path,tile_cm,roughness_factor,metalness_factor,sheen_factor,normal_scale,content_hash,palette_path,palette_hash,palette_count,palette_bounds,kalite_revision,updated_at,material_swatches(code,name,hex_color,albedo_path,thumb_path,legacy_albedo_path,legacy_thumb_path,legacy_source,file_hash,active,sort_order,deleted_at),material_json_path,material_json_hash,show_all_companies';

async function signCatalogAssets(values, {strict=false}={}) {
  const paths=[...new Set(values.map(assetPath).filter(path=>path&&!bundledAsset(path)&&!path.includes('://')))];
  const signed=new Map();
  for(let i=0;i<paths.length;i+=80){
    const {data,error}=await supabase.storage.from('chido-assets').createSignedUrls(paths.slice(i,i+80),3600);
    if(error){if(strict)throw error;console.warn('CHIDO signed asset batch unavailable',error);continue;}
    for(const item of data||[])if(item.signedUrl)signed.set(item.path,item.signedUrl);
  }
  return value=>{const path=assetPath(value);return bundledAsset(path)?path:(signed.get(path)||'');};
}

// Renew only the requested product preview, without fetching the catalog again.
export async function renewProductThumbnail(value){
 const u=new URL(value),prefix='/storage/v1/object/sign/chido-assets/images/';
 if(u.origin!==new URL(SUPABASE_URL).origin||!u.pathname.startsWith(prefix))throw Error('Invalid thumbnail URL');
 const path='images/'+decodeURIComponent(u.pathname.slice(prefix.length));
 if(path.includes('..'))throw Error('Invalid thumbnail path');
 const signed=demoMode?await (await import('./demo-client.js')).demoSignPath(path):(await signCatalogAssets([path],{strict:true}))(path);
 if(!signed)throw Error('Thumbnail URL unavailable');
 const fresh=new URL(signed),revision=u.searchParams.get('v');
 if(revision)fresh.searchParams.set('v',revision);
 return fresh.href;
}

let kaliteRequest=0;
export function refreshCloudMaterialsV3({membership:knownMembership=null,onCatalog}={}){
 if(demoMode)return import('./demo-client.js').then(m=>m.demoMaterialCatalog(onCatalog));
  const request=++kaliteRequest,startedAt=Date.now();
  // Each panel open independently reads the latest catalogue.
  const run=(async()=>{
    const {registerCloudMaterials,catalogAssetURL,listCloudMaterialFamilies}=await import('./cloud-product-registry.js');
    const membership=knownMembership||await getMembership({offlineAware:true});
    if(!membership?.user?.id||!membership.company_id)throw Error('حساب فعال در دسترس نیست.');
    const userId=membership.user.id;
    const query=(path,params)=>kaliteTransport.json('/rest/v1/'+path+'?'+new URLSearchParams(params),{userId});
    const lease=await validKaliteLease(membership);
    // No auth.getSession()/getUser() when the existing device lease is valid.
    const [familyRows,links]=lease?await kaliteLeaseRequest(lease,'catalog').then(data=>[data.families,data.links]):await Promise.all([
      query('material_families',{select:familyFields,active:'eq.true'}),
      query('company_materials',{select:'family_id',company_id:'eq.'+membership.company_id})
    ]);
    if(!Array.isArray(familyRows)||!Array.isArray(links))throw Error('فهرست کالیته‌های سرور معتبر نیست.');
    const f={data:familyRows},l={data:links};
    const allowed=new Set((l.data||[]).map(link=>link.family_id));
    const families=(f.data||[]).filter(family=>family.scope==='shared'
      ? (family.show_all_companies===true || allowed.has(family.id))
      : family.scope==='company'&&family.owner_company_id===membership.company_id);
    // Metadata only. Private URLs are signed on demand by fetchAsset, not in a batch.
    const resolve=value=>{const path=assetPath(value);return bundledAsset(path)?path:'';};
    const signedRows=rows=>rows.map(family=>({
      ...family,normal_url:resolve(family.normal_path),roughness_url:resolve(family.roughness_path),
      palette_url:resolve(family.palette_path),
      material_swatches:visibleSwatches(family).map(sw=>({
        ...sw,albedo_url:resolve(sw.albedo_path)||resolve(sw.legacy_albedo_path),
        thumb_url:resolve(sw.thumb_path)||resolve(sw.legacy_thumb_path)||resolve(sw.albedo_path)||resolve(sw.legacy_albedo_path)
      }))
    }));
    const owner=membership.company_id+':'+membership.user.id;
    const current=()=>request===kaliteRequest;
    const assertAccount=async()=>{
      if(lease){if((await validKaliteLease(membership))?.owner!==owner)throw Error('حساب فعال تغییر کرده است.');}
      else if(kaliteTransport.currentUser()!==userId)throw Error('نشست حساب فعال تغییر کرده است.');
    };
    if(!current())return null;
    await assertAccount();
    if(!current())return null;
    // Database rows carry the same committed settings as the manifest. Publish the tabs immediately.
    const cacheSnapshot=async rows=>{try{
      const {cacheMaterialSnapshot,assetIdentity}=await import('./offline-store.js');
      const keys=new Set();for(const f of listCloudMaterialFamilies())for(const url of [f.paletteUrl,f.normalUrl,f.roughnessUrl,...f.swatches.flatMap(s=>[s.albedoUrl,s.thumbUrl])]){const key=assetIdentity(url);if(key)keys.add(key);}
      await cacheMaterialSnapshot(owner,rows,[...keys],startedAt);
    }catch(error){console.warn('Palette cache save failed',error);}};
    const metadata=signedRows(families);
    registerCloudMaterials(metadata,{owner,preserveUnavailable:true});
    onCatalog?.();
    globalThis.dispatchEvent?.(new Event('chido-kalite-catalog'));
    await cacheSnapshot(metadata);
    // Only read JSON files referenced by an authorized family; no arbitrary JSON storage URLs.
    const withJson=await Promise.all(families.map(async family=>{
      if(!family.material_json_path)return family;
      const url=catalogAssetURL('',family.material_json_path,family.material_json_hash);if(!url)return family;
      try{
        const u=new URL(url,location.href);if(family.material_json_hash)u.searchParams.set('v',family.material_json_hash);
        const {fetchAsset}=await import('./model-asset-cache.js?v=20261214sync28');
        const response=await fetchAsset(u.href,{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('Kalite JSON unavailable');
        const json=await response.json();
        if(json.schema!==1||json.code!==family.code||json.kind!==family.kind||!Array.isArray(json.slots)||json.slots.length!==Number(json.count)||json.slots.length>100||!json.settings)throw Error('Invalid Kalite JSON');
        if(json.slots.some((slot,i)=>slot.slot!==i+1||slot.code!==family.code+'-'+String(i+1).padStart(2,'0')||!/^#[0-9a-f]{6}$/i.test(slot.hex)))throw Error('Invalid Kalite slots');
        return {...family,kalite_json:json};
      }catch(error){console.warn('Kalite JSON unavailable:',family.code,error);return family;}
    }));
    const signedFamilies=signedRows(withJson);
    if(!current())return null;
    await assertAccount();
    if(!current())return null;
    registerCloudMaterials(signedFamilies,{owner,preserveUnavailable:true});
    onCatalog?.();
    globalThis.dispatchEvent?.(new Event('chido-kalite-catalog'));
    await cacheSnapshot(signedFamilies);
    return signedFamilies;
  })();
  return run;
}

export async function loadUnifiedCatalogV3({strictOffline=false,membership=null,sets=[],includeMaterials=true,signModels=true}={}) {
  const {registerSyncManifest,showroomProducts}=await import('./cloud-product-registry.js');
  const [p,m]=await Promise.all([
    supabase.from('products').select('id,company_id,product_code,catalog_index,name,category,set_name,size_m,status,active,asset_path,thumbnail_path,metadata,reference_image_path,live_glb_path,live_thumb_path,glb_hash,companies(code,name)')
      .eq('status','live').eq('active',true),
    supabase.from('asset_sync_manifest').select('storage_path,file_hash,file_mtime,synced_at')
  ]);
  if(p.error)throw p.error;
  if(m.error&&strictOffline)throw m.error;
  if(m.error)console.warn('CHIDO sync manifest unavailable',m.error);
  else registerSyncManifest(m.data||[]);
  const products=membership?showroomProducts(p.data||[],{companyId:membership.company_id,companyCode:membership.company?.code,sets}):p.data||[];
  const [resolve,materials]=await Promise.all([
    signCatalogAssets(products.flatMap(row=>[...(signModels?[row.live_glb_path||row.asset_path]:[]),row.live_thumb_path,row.thumbnail_path])),
    includeMaterials?refreshCloudMaterialsV3({membership}).catch(error=>{console.warn('CHIDO material catalog unavailable',error);return null;}):Promise.resolve(null)
  ]);
  const rows=products.map(row=>({
    ...row,asset_url:resolve(row.live_glb_path||String(row.asset_path||'')),
    thumbnail_url:resolve(row.live_thumb_path)||resolve(row.thumbnail_path),signed_at:Date.now()
  }));
  if(membership){const current=await getMembership({offlineAware:true});if(!current||current.company_id!==membership.company_id||current.user.id!==membership.user.id)throw Error('حساب کتابخانه تغییر کرده است.');}
  registerCloudProducts(rows,{unified:true});
  return {products:rows,materials,manifestRows:m.data||[],manifestCount:(m.data||[]).length};
}

