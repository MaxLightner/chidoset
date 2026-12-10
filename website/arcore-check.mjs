// Google-certified Android (Google Play) models only.
const words={
 'سامسونگ':'samsung','سامسنگ':'samsung','گلکسی':'galaxy','گالکسی':'galaxy',
 'شیائومی':'xiaomi','شیایومی':'xiaomi','شیامی':'xiaomi','ردمی':'redmi','پوکو':'poco',
 'گوگل':'google','پیکسل':'pixel','هواوی':'huawei','هوآوی':'huawei','آنر':'honor','انر':'honor',
 'وانپلاس':'oneplus','ریلمی':'realme','اوپو':'oppo','اپو':'oppo','ویوو':'vivo','ویو':'vivo',
 'موتورولا':'motorola','نوکیا':'nokia','سونی':'sony','ایسوس':'asus','لنوو':'lenovo',
 'ال جی':'lg','الجی':'lg','اچ تی سی':'htc','اینفینیکس':'infinix','تکنو':'tecno',
 'ناتینگ':'nothing','نوتینگ':'nothing','آیفون':'iphone','ایفون':'iphone',
 'نوت':'note','پرو':'pro','پلاس':'plus','اولترا':'ultra','الترا':'ultra','آلترا':'ultra',
 'مکس':'max','مینی':'mini','لایت':'lite','فولد':'fold','فلیپ':'flip','تب':'tab','تبلت':'tab',
 'فایو جی':'5g','فور جی':'4g','اف ای':'fe','جی تی':'gt','ان اف سی':'nfc',
 'اس':'s','اِس':'s','ای':'a','آ':'a','اِی':'a','ا':'a','ام':'m','اف':'f','اکس':'x','ایکس':'x','زد':'z','زی':'z','سی':'c','تی':'t','جی':'g','وی':'v','بی':'b','پی':'p','آر':'r','ار':'r','دی':'d','کی':'k','ان':'n'
};
export const normalize=value=>{
 let s=String(value||'').normalize('NFKC').toLowerCase().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/ي|ى/g,'ی').replace(/ك/g,'ک').replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[\u200c\u200d]/g,' ').replace(/\+/g,' plus ').replace(/[^a-z0-9\p{L}]+/gu,' ').trim().replace(/\s+/g,' ');
 s=s.replace(/وان پلاس/g,'oneplus').replace(/شی ائومی/g,'xiaomi').replace(/ریل می/g,'realme').replace(/ال جی/g,'lg').replace(/اچ تی سی/g,'htc').replace(/فایو جی/g,'5g').replace(/فور جی/g,'4g').replace(/اف ای/g,'fe').replace(/جی تی/g,'gt').replace(/ان اف سی/g,'nfc');
 s=s.replace(/([\u0600-\u06ff])(?=\d)/gu,'$1 ').replace(/(\d)(?=[\u0600-\u06ff])/gu,'$1 ');
 s=s.split(' ').map(t=>words[t]||t).join(' ');
 return s.replace(/\b([a-z])\s+(\d)/g,'$1$2').replace(/\b([45])\s+g\b/g,'$1g').trim().replace(/\s+/g,' ');
};
const variants=d=>[d.name,d.brand+' '+d.name,...(d.aliases||[])].map(normalize);
export function lookupDevice(devices,query){
 const q=normalize(query);if(!q)return {state:'idle',matches:[]};
 const exact=devices.filter(d=>variants(d).includes(q));
 if(exact.length===1)return {state:'yes',matches:exact};
 if(exact.length>1)return {state:'idle',matches:exact};
 const tokens=q.split(' ');
 const scored=devices.map(d=>{
  const words=normalize([d.brand,d.name,...(d.aliases||[])].join(' ')).split(' ');
  if(!tokens.every(t=>words.some(w=>w.startsWith(t))))return null;
  const name=normalize(d.name),full=normalize(d.brand+' '+d.name);
  const score=(name.includes(q)||full.includes(q)?30:0)+tokens.filter(t=>words.includes(t)).length*10-name.length*.1;
  return {d,score};
 }).filter(Boolean).sort((a,b)=>b.score-a.score);
 return {state:scored.length?'idle':'no',matches:scored.slice(0,30).map(x=>x.d)};
}
if(typeof document!=='undefined'){
 const form=document.querySelector('#arcore-check'),input=document.querySelector('#arcore-model'),status=document.querySelector('#arcore-status'),message=document.querySelector('#arcore-message'),suggestions=document.querySelector('#arcore-suggestions');
 if(form&&input&&status&&message&&suggestions){
  let pending=null,seq=0,active=-1,choices=[];
  const getList=()=>pending||(pending=fetch(new URL('./arcore-devices.json',import.meta.url),{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('list');return r.json()}).then(v=>{if(!Array.isArray(v.devices)||v.devices.length<100||v.source!=='https://developers.google.com/ar/devices')throw Error('invalid list');return v.devices}).catch(e=>{pending=null;throw e}));
  const show=(state,text)=>{status.dataset.state=state;status.setAttribute('aria-label',text||'هنوز بررسی نشده');message.textContent=text;};
  const close=()=>{choices=[];active=-1;suggestions.hidden=true;suggestions.replaceChildren();input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');};
  const confirm=d=>{++seq;input.value=d.brand+' '+d.name;close();show('yes','در فهرست رسمی ARCore گوگل است؛ اجرای چیدو به مرورگر و سرویس AR نیز بستگی دارد.');};
  const highlight=i=>{active=i;[...suggestions.children].forEach((el,j)=>el.setAttribute('aria-selected',String(j===i)));const el=suggestions.children[i];if(el){input.setAttribute('aria-activedescendant',el.id);el.scrollIntoView({block:'nearest'});}else input.removeAttribute('aria-activedescendant');};
  const suggest=matches=>{close();if(!matches.length)return;choices=matches;suggestions.replaceChildren(...matches.map((d,i)=>{const o=document.createElement('div');o.id='arcore-option-'+i;o.className='device-option';o.setAttribute('role','option');o.setAttribute('aria-selected','false');o.textContent=d.brand+' '+d.name;o.addEventListener('pointerdown',e=>e.preventDefault());o.addEventListener('click',()=>confirm(d));return o;}));suggestions.hidden=false;input.setAttribute('aria-expanded','true');};
  const search=async(submit=false)=>{const id=++seq;close();show('idle','');const q=input.value.trim();if(!q){if(submit){show('idle','نام یا مدل گوشی را وارد کنید.');input.focus();}return;}if(!submit&&q.length<2)return;if(submit)show('busy','در حال بررسی…');try{const rows=await getList();if(id!==seq)return;const r=lookupDevice(rows,q);if(submit&&r.state==='yes'){confirm(r.matches[0]);return;}if(r.matches.length){suggest(r.matches);if(submit)show('idle','مدل دقیق را از فهرست انتخاب کنید.');}else if(submit)show('no','در فهرست رسمی گوگل یافت نشد.');}catch{if(id===seq&&submit)show('idle','فهرست موقتاً در دسترس نیست؛ دوباره بررسی کنید.');}};
  input.addEventListener('input',()=>search());
  input.addEventListener('focus',()=>{if(input.value.trim()&&status.dataset.state!=='yes')search();});
  form.addEventListener('submit',e=>{e.preventDefault();if(active>=0&&choices[active])confirm(choices[active]);else search(true);});
  input.addEventListener('keydown',e=>{if(e.key==='Escape'){++seq;close();return;}if(!choices.length)return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();highlight(e.key==='ArrowDown'?(active+1)%choices.length:(active<=0?choices.length-1:active-1));}else if(e.key==='Enter'&&active>=0){e.preventDefault();confirm(choices[active]);}});
  form.addEventListener('focusout',e=>{if(!form.contains(e.relatedTarget)){++seq;close();}});
  document.addEventListener('pointerdown',e=>{if(!form.contains(e.target)){++seq;close();}});
  (async()=>{try{const ua=navigator.userAgentData;if(ua?.platform==='Android'&&typeof ua.getHighEntropyValues==='function'){const {model}=await ua.getHighEntropyValues(['model']);if(model&&model!=='K'&&!input.value)input.value=model;}}catch{}})();
 }
}
