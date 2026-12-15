-- Single server-clock, account-scoped host poll; existing RLS remains in force.
create or replace function public.chido_pending_host_views(p_client_id uuid)
returns setof public.live_view_requests
language sql stable security invoker set search_path=''
as $$
 select v.* from public.live_view_requests v
 join public.live_sessions s on s.id=v.session_id
 where s.host_user_id=(select auth.uid())
 and s.revoked_at is null and s.expires_at>now()
 and (
   (v.status='approved' and v.host_client_id=p_client_id)
   or (v.status in ('requested','seen') and (v.host_client_id is null or v.host_client_id=p_client_id))
 )
 order by case when v.status='approved' then 0 else 1 end,v.created_at desc
 limit 220
$$;
revoke all on function public.chido_pending_host_views(uuid) from public,anon;
grant execute on function public.chido_pending_host_views(uuid) to authenticated;

