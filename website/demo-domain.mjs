import {buildLayout,layoutOptions} from '../layout-templates.js';
export const PUBLIC_DEMO_INDEXES=Object.freeze([22,23,24,25,26,27,28,29,30,31,32]);
export function publicModels(doc){
 return (doc?.items||[]).filter(x=>x.kind==='model'&&x.status==='published'&&!x.company&&PUBLIC_DEMO_INDEXES.includes(x.catalog_index)&&/^assets\/chido\/[a-zA-Z0-9_.-]+\.glb$/.test(x.files?.glb||''));
}
export function publicSwatches(doc,role){
 // The six original bundled demo swatches are public repository files, even though the Studio migration labels them draft.
 const allowed=role==='fabric'?['dark','creme','gray']:role==='wood'?['oak','walnut','black']:[];
 return (doc?.items||[]).filter(x=>x.kind===role&&x.legacy===true&&allowed.includes(x.name)&&x.id==='legacy-'+role+'-'+x.name&&!['archived','deleted'].includes(x.status)&&/^(?:assets\/library\/materials\/)(?:fabric|wood)\/[a-zA-Z0-9_-]+\/color\.jpg$/.test(x.files?.color||''));
}
export const demoLayouts=()=>layoutOptions('پذیرایی').filter(x=>['conversation','tv','u','l','facing'].includes(x.id));
export function demoRecipe(kind,available){
 const layout=buildLayout({room:'پذیرایی',kind,capacity:7});
 return layout.items.map(x=>{
  const index=x.index===0?(x.seats===2?23:22):x.index===1?24:x.index===7?31:x.index===6?29:x.index===12?26:25;
  return {index,x:x.x,z:x.z,rotation:x.rotation||0};
 }).filter(x=>available.has(x.index));
}
export function numberedSlots(slots,labels){
 const counts={},seen={};for(const s of slots)counts[s.role]=(counts[s.role]||0)+1;
 return slots.map(s=>{const n=seen[s.role]=(seen[s.role]||0)+1;return {...s,label:(labels[s.role]||s.name)+(counts[s.role]>1?' '+n:'')};});
}
