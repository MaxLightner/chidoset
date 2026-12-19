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
