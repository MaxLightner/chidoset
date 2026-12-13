// This small, local entry remains visible if the application module cannot load.
const host=document.querySelector('#app');
let loadingTimer;
function loadApplication(){
 host.innerHTML='<section class="page" data-app-loading role="status"><h1>چیدو</h1><p>در حال بازکردن اپلیکیشن…</p></section>';
 loadingTimer=setTimeout(()=>{
  const message=host.querySelector('[data-app-loading] p');
  if(message)message.textContent='بارگذاری طول کشیده؛ اتصال اینترنت را بررسی کن. هنوز در حال تلاش هستیم…';
 },10000);
 import('./app.js?v=20261214isolation29').catch(error=>{
  host.innerHTML='<section class="page" role="alert"><h1>چیدو باز نشد</h1><p>دریافت فایل‌های اپلیکیشن کامل نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.</p><button type="button" class="primary" data-retry-app>تلاش دوباره</button> <a href="website/">بازگشت به سایت</a></section>';
  const details=document.createElement('details'),label=document.createElement('summary'),reason=document.createElement('p');
  label.textContent='جزئیات خطای شروع';
  reason.dir='ltr';reason.style.overflowWrap='anywhere';
  reason.textContent=String(error?.message||error).replace(/[?#][^\s'"]*/g,'').slice(0,240);
  details.append(label,reason);host.firstElementChild.append(details);
  host.querySelector('[data-retry-app]').onclick=()=>location.reload();
 }).finally(()=>clearTimeout(loadingTimer));
}
void import('./offline-ui.js?v=20261214isolation29').catch(()=>{});
loadApplication();
