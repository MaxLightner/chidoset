-- The Edge Function verifies the signed device grant before invoking this narrow RPC.
-- No anonymous or regular authenticated role can use this entrypoint.
create or replace function public.chido_direct_live_device(
 p_user uuid, p_member uuid, p_company uuid, p_branch uuid, p_member_role text,
 p_client uuid, p_action text, p_request uuid default null, p_scene jsonb default null, p_camera jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
 if p_action not in ('register','status','approve','publish','stop','leave') then
  raise exception 'Invalid device display command' using errcode='22023';
 end if;
 if not exists (
  select 1 from public.company_memberships m
  join public.companies c on c.id=m.company_id
  join auth.users u on u.id=m.user_id
  where m.id=p_member and m.user_id=p_user and m.company_id=p_company
   and m.branch_id is not distinct from p_branch and m.role::text=p_member_role
   and m.status='active' and c.status='active' and c.subscription_active=true and not coalesce(c.archived,false)
   and (u.banned_until is null or u.banned_until<=now())
   and (p_branch is null or exists (select 1 from public.branches b where b.id=p_branch and b.company_id=p_company and b.status='active'))
   and (not exists (select 1 from public.subscriptions s where s.company_id=p_company)
     or exists (select 1 from public.subscriptions s where s.company_id=p_company and s.status in ('active','trial') and s.starts_at<=now() and s.ends_at>now()))
 ) then raise exception 'Device account is not authorized' using errcode='42501'; end if;
 perform set_config('request.jwt.claim.sub',p_user::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',p_user,'role','authenticated')::text,true);
 return private.chido_direct_live_command('device',p_client,p_action,p_request,p_scene,p_camera);
end $$;
revoke all on function public.chido_direct_live_device(uuid,uuid,uuid,uuid,text,uuid,text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.chido_direct_live_device(uuid,uuid,uuid,uuid,text,uuid,text,uuid,jsonb,jsonb) to service_role;
