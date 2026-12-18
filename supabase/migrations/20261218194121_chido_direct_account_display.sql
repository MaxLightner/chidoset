-- Direct dashboard display: one site slot and one device slot per authenticated account.
-- Slot ownership and the consent state are independent from device clocks and QR sessions.
create table if not exists private.chido_direct_live_accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 site_client uuid,
 device_client uuid,
 request_id uuid,
 status text not null default 'idle' check (status in ('idle','requested','approved','ended')),
 scene_state jsonb,
 camera_state jsonb,
 snapshot_seq bigint not null default 0
);
create table if not exists private.chido_direct_live_entries (
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null check (role in ('site','device')),
 client_id uuid not null,
 primary key(user_id,role,client_id)
);
alter table private.chido_direct_live_accounts enable row level security;
alter table private.chido_direct_live_entries enable row level security;
revoke all on private.chido_direct_live_accounts,private.chido_direct_live_entries from public,anon,authenticated;

create or replace function private.chido_direct_live_command(p_role text,p_client uuid,p_action text,p_request uuid,p_scene jsonb,p_camera jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
 uid uuid := auth.uid();
 row_state private.chido_direct_live_accounts%rowtype;
 first_entry boolean := false;
 active_slot boolean := false;
begin
 if uid is null or p_client is null or p_role not in ('site','device') then
  raise exception 'Authentication and valid display role required' using errcode='42501';
 end if;
 if p_action not in ('register','status','request','approve','publish','stop','leave') then
  raise exception 'Invalid display command' using errcode='22023';
 end if;
 if p_action='register' then
  insert into private.chido_direct_live_accounts(user_id) values(uid) on conflict do nothing;
 end if;
 select * into row_state from private.chido_direct_live_accounts where user_id=uid for update;
 if not found then return jsonb_build_object('active',false,'status','idle'); end if;
 if p_action='register' then
  insert into private.chido_direct_live_entries(user_id,role,client_id) values(uid,p_role,p_client) on conflict do nothing returning true into first_entry;
  -- A reconnect by an already superseded page cannot steal the slot back.
  if coalesce(first_entry,false) then
   if p_role='site' then
    update private.chido_direct_live_accounts set site_client=p_client,request_id=null,status='idle',scene_state=null,camera_state=null,snapshot_seq=0 where user_id=uid;
   else
    update private.chido_direct_live_accounts set device_client=p_client,
     request_id=case when status='approved' and site_client is not null then gen_random_uuid() else request_id end,
     status=case when status='approved' and site_client is not null then 'requested' else status end,
     scene_state=null,camera_state=null,snapshot_seq=0 where user_id=uid;
   end if;
  end if;
  select * into row_state from private.chido_direct_live_accounts where user_id=uid;
 end if;
 active_slot := coalesce(case when p_role='site' then row_state.site_client=p_client else row_state.device_client=p_client end,false);
 if not active_slot then return jsonb_build_object('active',false,'status','superseded'); end if;
 if p_action='request' and p_role='site' and p_request is not null and row_state.request_id is distinct from p_request then
  update private.chido_direct_live_accounts set request_id=p_request,status='requested',scene_state=null,camera_state=null,snapshot_seq=0 where user_id=uid;
 elsif p_action='approve' and p_role='device' and row_state.request_id=p_request and row_state.status='requested' and row_state.site_client is not null then
  update private.chido_direct_live_accounts set status='approved' where user_id=uid;
 elsif p_action='publish' and p_role='device' and row_state.request_id=p_request and row_state.status='approved' then
  update private.chido_direct_live_accounts set scene_state=coalesce(p_scene,scene_state),camera_state=coalesce(p_camera,camera_state),snapshot_seq=snapshot_seq+1 where user_id=uid;
 elsif p_action='stop' and row_state.request_id=p_request then
  update private.chido_direct_live_accounts set status='ended' where user_id=uid;
 elsif p_action='leave' then
  if p_role='site' then
   update private.chido_direct_live_accounts set site_client=null,status='ended' where user_id=uid;
  else
   update private.chido_direct_live_accounts set device_client=null,status=case when site_client is not null and status in ('requested','approved') then 'requested' else 'ended' end,
    request_id=case when site_client is not null and status in ('requested','approved') then gen_random_uuid() else request_id end,
    scene_state=null,camera_state=null,snapshot_seq=0 where user_id=uid;
  end if;
 end if;
 select * into row_state from private.chido_direct_live_accounts where user_id=uid;
 return jsonb_build_object(
  'active',p_action<>'leave',
  'site_client',row_state.site_client,'device_client',row_state.device_client,
  'request_id',row_state.request_id,'status',row_state.status,'snapshot_seq',row_state.snapshot_seq,
  'scene_state',case when p_role='site' and row_state.status='approved' then row_state.scene_state else null end,
  'camera_state',case when p_role='site' and row_state.status='approved' then row_state.camera_state else null end
 );
end $$;
revoke all on function private.chido_direct_live_command(text,uuid,text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant usage on schema private to authenticated;
grant execute on function private.chido_direct_live_command(text,uuid,text,uuid,jsonb,jsonb) to authenticated;
create or replace function public.chido_direct_live(p_role text,p_client uuid,p_action text,p_request uuid default null,p_scene jsonb default null,p_camera jsonb default null)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.chido_direct_live_command(p_role,p_client,p_action,p_request,p_scene,p_camera) $$;
revoke all on function public.chido_direct_live(text,uuid,text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.chido_direct_live(text,uuid,text,uuid,jsonb,jsonb) to authenticated;

-- Private broadcast topic is per consent and only readable/writable by the same account.
create or replace function private.chido_direct_live_topic_allowed()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from private.chido_direct_live_accounts a
 where a.user_id=(select auth.uid()) and a.status='approved' and a.site_client is not null and a.device_client is not null
 and (select realtime.topic())='chido-direct:'||a.request_id::text) $$;
revoke all on function private.chido_direct_live_topic_allowed() from public,anon,authenticated;
grant execute on function private.chido_direct_live_topic_allowed() to authenticated;
create policy chido_direct_live_broadcast_read on realtime.messages for select to authenticated
 using(extension='broadcast' and (select private.chido_direct_live_topic_allowed()));
create policy chido_direct_live_broadcast_send on realtime.messages for insert to authenticated
 with check(extension='broadcast' and (select private.chido_direct_live_topic_allowed()));
notify pgrst,'reload schema';
