// This small, local entry remains visible if the application module cannot load.
const host=document.querySelector('#app');
let loadingTimer;
function loadApplication(){
 host.innerHTML='<section class="page" data-app-loading role="status"><h1>چیدو</h1><p>در حال بازکردن اپلیکیشن…</p></section>';
 loadingTimer=setTimeout(()=>{
  const message=host.querySelector('[data-app-loading] p');
  if(message)message.textContent='بارگذاری طول کشیده؛ اتصال اینترنت را بررسی کن. هنوز در حال تلاش هستیم…';
 },10000);
 import('./app.js?v=20261227model1').catch(error=>{
  host.innerHTML='<section class="page" role="alert"><h1>چیدو باز نشد</h1><p>دریافت فایل‌های اپلیکیشن کامل نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.</p><button type="button" class="primary" data-retry-app>تلاش دوباره</button>'+((location.pathname.replace(/\/$/,'')==='/demo')?'':' <a href="website/">بازگشت به سایت</a>')+'</section>';
  const details=document.createElement('details'),label=document.createElement('summary'),reason=document.createElement('p');
  label.textContent='جزئیات خطای شروع';
  reason.dir='ltr';reason.style.overflowWrap='anywhere';
  reason.textContent=String(error?.message||error).replace(/[?#][^\s'"]*/g,'').slice(0,240);
  details.append(label,reason);host.firstElementChild.append(details);
  host.querySelector('[data-retry-app]').onclick=()=>location.reload();
 }).finally(()=>clearTimeout(loadingTimer));
}
// Show the verified installed app immediately. Check for updates in the background;
// the worker still activates only on the home screen and never mixes releases.
const demo=location.pathname.replace(/\/$/,'')==='/demo';
if(demo){
 void import('./demo-client.js').then(m=>m.demoCatalog()).catch(()=>{});
 loadApplication();
}else{
 loadApplication();
 const home=!location.hash||location.hash==='#welcome'||location.hash==='#access';
 if(home&&navigator.onLine!==false&&navigator.serviceWorker?.controller){
  const start=()=>void import('./offline-ui.js?v=20261227model1').then(ui=>ui.updateChido({force:false})).catch(error=>console.warn('Continuing with verified installed release',error));
  if(typeof requestIdleCallback==='function')requestIdleCallback(start,{timeout:1500});else setTimeout(start,0);
 }
}
