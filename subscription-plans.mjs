// Canonical commercial offers. Historical subscription codes remain readable.
export const PLANS=Object.freeze([
 Object.freeze({id:'start',title:'طرح آغاز',period:'یک ماه',price:3000000,regularPrice:5000000,description:'یک محصول مبلمان؛ شروع همکاری با سرمایه‌گذاری محدود'}),
 Object.freeze({id:'annual',title:'طرح سالانه',period:'یک سال',price:12000000,regularPrice:20000000,extraUser:2400000,description:'یک لایسنس؛ ۸۰٪ تخفیف برای هر لایسنس اضافه'}),
 Object.freeze({id:'half',title:'طرح شش‌ماهه',period:'شش ماه',price:8000000,regularPrice:12000000,description:'استفاده شش‌ماهه؛ تعداد کاربران طبق توافق'}),
 Object.freeze({id:'organization',title:'طرح سازمانی',period:'توافقی',price:null,description:'شرایط اختصاصی متناسب با نیاز مجموعه'})
]);
export const countLicenses=v=>Math.max(1,Math.min(999,Math.trunc(Number(v)||1)));
export const annualPrice=v=>PLANS[1].price+(countLicenses(v)-1)*PLANS[1].extraUser;
export function planCode(id,users=1){if(id==='start')return 'start-v2-1';if(id==='annual'||id==='half'||id==='organization')return id+'-v2-'+countLicenses(users);throw Error('طرح معتبر نیست.');}
export function decodePlan(code){const m=/^(start|annual|half|organization)-v2-([1-9][0-9]{0,2})$/.exec(String(code||''));if(!m||m[1]==='start'&&m[2]!=='1')return null;return {id:m[1],users:Number(m[2])};}
export function planTitle(code){if(!code)return 'اشتراک ثبت نشده';const current=decodePlan(code);if(current)return PLANS.find(p=>p.id===current.id).title+' · '+current.users.toLocaleString('fa-IR')+' لایسنس';const old={demo:'دسترسی نمایشی قبلی',pilot:'طرح اولیه قبلی',trial:'آزمایشی قبلی',quarter:'سه‌ماهه قبلی',half:'شش‌ماهه قبلی',annual:'سالانه قبلی',lifetime:'بلندمدت قبلی'};return old[code]||'اشتراک ثبت‌شده ('+code+')';}
export function currentSubscription(records=[],now=Date.now()){return records.filter(s=>['active','trial'].includes(s.status)&&Date.parse(s.starts_at)<=now&&Date.parse(s.ends_at)>now).sort((a,b)=>Date.parse(b.starts_at)-Date.parse(a.starts_at))[0]||null;}
