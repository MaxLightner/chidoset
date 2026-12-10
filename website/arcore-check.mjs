// Google-certified Android (Google Play) models only. A list match is not a WebXR runtime test.
export const normalize = value => String(value||'').normalize('NFKC').toLowerCase().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/\+/g,' plus ').replace(/[^a-z0-9\p{L}]+/gu,' ').trim().replace(/\s+/g,' ');
export function lookupDevice(devices, query){
 const q=normalize(query);if(!q)return {state:'idle',matches:[]};
 const exact=devices.filter(d=>[d.name,d.brand+' '+d.name,...(d.aliases||[])].some(v=>normalize(v)===q));
 if(exact.length===1)return {state:'yes',matches:exact};
 if(exact.length>1)return {state:'idle',matches:exact};
 const tokens=q.split(' ');
 const matches=devices.filter(d=>[d.brand,d.name,...(d.aliases||[])].some(Boolean)&&tokens.every(t=>normalize([d.brand,d.name,...(d.aliases||[])].join(' ')).includes(t))).slice(0,10);
 return {state:matches.length?'idle':'no',matches};
}
if(typeof document!=='undefined'){
 const form=document.querySelector('#arcore-check'),input=document.querySelector('#arcore-model'),status=document.querySelector('#arcore-status'),message=document.querySelector('#arcore-message'),suggestions=document.querySelector('#arcore-suggestions');
 if(form&&input&&status&&message&&suggestions){
  let pending=null,seq=0;
  const getList=()=>pending||(pending=fetch(new URL('./arcore-devices.json',import.meta.url),{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('list');return r.json()}).then(v=>{if(!Array.isArray(v.devices)||v.devices.length<100||v.source!=='https://developers.google.com/ar/devices')throw Error('invalid list');return v.devices}).catch(e=>{pending=null;throw e}));
  const show=(state,text)=>{status.dataset.state=state;status.setAttribute('aria-label',text||'هنوز بررسی نشده');message.textContent=text;};
  const suggest=matches=>{suggestions.replaceChildren(...matches.map(d=>{const o=document.createElement('option');o.value=d.brand+' '+d.name;return o;}))};
  input.addEventListener('input',async()=>{const id=++seq;show('idle','');suggest([]);if(input.value.trim().length<2)return;try{const rows=await getList();if(id!==seq)return;const r=lookupDevice(rows,input.value);suggest(r.matches.slice(0,10));}catch{}});
  form.addEventListener('submit',async e=>{e.preventDefault();const id=++seq;const query=input.value.trim();if(!query){show('idle','نام یا مدل گوشی را وارد کنید.');input.focus();return;}show('busy','در حال بررسی…');try{const rows=await getList();if(id!==seq)return;const r=lookupDevice(rows,query);suggest(r.matches.slice(0,10));if(r.state==='yes'){const d=r.matches[0];input.value=d.brand+' '+d.name;show('yes','در فهرست رسمی ARCore گوگل است؛ اجرای چیدو به مرورگر و سرویس AR نیز بستگی دارد.');}else if(r.matches.length){show('idle','مدل دقیق را از پیشنهادها انتخاب کنید.');input.focus();}else{show('no','در فهرست رسمی گوگل یافت نشد.');}}catch{if(id===seq)show('idle','فهرست موقتاً در دسترس نیست؛ دوباره بررسی کنید.');}});
  (async()=>{try{const ua=navigator.userAgentData;if(ua?.platform==='Android'&&typeof ua.getHighEntropyValues==='function'){const {model}=await ua.getHighEntropyValues(['model']);if(model&&model!=='K'&&!input.value){input.value=model;}}}catch{}})();
 }
}
