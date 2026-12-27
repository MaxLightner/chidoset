// The lease is an existing CHIDO device credential, not a Supabase JWT.
// Verify using a SERVER-derived trusted key; never trust the public key supplied by a client.
const DAY=86400000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
export async function verifiedLease(input,verify,now=Date.now()){
 try{
  const {payload,signature,device}=input||{};
  if(typeof payload!=='string'||!payload.length||payload.length>16384||typeof signature!=='string'||signature.length>100||!UUID.test(device))return null;
  const bytes=decode(payload),sig=decode(signature);
  if(sig.length!==64||!await verify(bytes,sig))return null;
  const p=JSON.parse(new TextDecoder().decode(bytes)),m=p.membership;
  if(p.version!==1||p.device!==device||!Number.isFinite(p.issuedAt)||!Number.isFinite(p.expiresAt)||p.issuedAt>now+300000||p.expiresAt<=now||p.expiresAt<=p.issuedAt||p.expiresAt-p.issuedAt>30*DAY||!UUID.test(m?.id)||!UUID.test(m?.user?.id)||!UUID.test(m?.company_id)||!['branch','company_admin'].includes(m.role)||(m.branch_id&&!UUID.test(m.branch_id)))return null;
  return p;
 }catch{return null;}
}
export function authorizedFamilies(rows,links,companyId){
 const assigned=new Set(links.map(x=>x.family_id));
 return rows.filter(f=>f.active!==false&&(f.scope==='shared'?(f.show_all_companies===true||assigned.has(f.id)):f.scope==='company'&&f.owner_company_id===companyId))
 .map(f=>({...f,material_swatches:(f.material_swatches||[]).filter(s=>s.active!==false&&!s.deleted_at)}));
}
const rawPath=s=>String(s||'').replace(/^storage:\/\/chido-assets\//,'');
export function materialPathAllowed(families,path){
 if(typeof path!=='string'||!path.startsWith('materials/')||path.length>900||path.includes('..')||path.includes('\\')||path.includes('\0'))return false;
 return families.some(f=>[f.palette_path,f.material_json_path,f.normal_path,f.roughness_path,...f.material_swatches.flatMap(s=>[s.albedo_path,s.thumb_path,s.legacy_albedo_path,s.legacy_thumb_path])].some(v=>v&&rawPath(v)===path));
}
