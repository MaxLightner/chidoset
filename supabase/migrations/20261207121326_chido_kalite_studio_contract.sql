-- CHIDO Studio 3.10.2: additive metadata and reservation contract.
alter table public.material_families
 add column if not exists palette_path text,
 add column if not exists palette_hash text,
 add column if not exists palette_count integer check (palette_count between 1 and 100),
 add column if not exists palette_bounds jsonb check (palette_bounds is null or jsonb_typeof(palette_bounds)='array'),
 add column if not exists material_json_path text,
 add column if not exists material_json_hash text,
 add column if not exists sheen_factor numeric not null default 0 check (sheen_factor between 0 and 1),
 add column if not exists kalite_revision bigint not null default 0;
-- Reservations are admin-only, not exposed to customers or anonymous users.
create table if not exists public.kalite_code_reservations (
 code text primary key check (code ~ '^SHD-(FAB|WOD)-[0-9]{3,9}$'),
 family_id uuid not null unique,
 created_at timestamptz not null default now()
);
alter table public.kalite_code_reservations enable row level security;
revoke all on public.kalite_code_reservations from public,anon,authenticated;
grant select,insert on public.kalite_code_reservations to authenticated;
grant select,insert on public.kalite_code_reservations to service_role;
create policy kalite_reservation_admin_read on public.kalite_code_reservations for select to authenticated using ((select public.chido_is_platform_admin()));
create policy kalite_reservation_admin_insert on public.kalite_code_reservations for insert to authenticated with check ((select public.chido_is_platform_admin()));
create or replace function public.reserve_kalite_code(p_kind text,p_family_id uuid,p_local_floor integer default 0)
returns text language plpgsql security invoker set search_path='' as $$
declare tag text; n bigint; candidate text;
begin
 if current_user <> 'service_role' and not coalesce(public.chido_is_platform_admin(),false) then raise exception 'Kalite admin required' using errcode='42501'; end if;
 tag:=case p_kind when 'fabric' then 'FAB' when 'wood' then 'WOD' end;
 if tag is null or p_family_id is null or p_local_floor is null or p_local_floor<0 or p_local_floor>=999999999 then raise exception 'Invalid reservation'; end if;
 -- Single lock also serializes older client inserts using the trigger below.
 perform pg_catalog.pg_advisory_xact_lock(48312071);
 select code into candidate from public.kalite_code_reservations where family_id=p_family_id;
 if candidate is not null then
  if candidate not like 'SHD-'||tag||'-%' then raise exception 'Family kind differs from reservation'; end if;
  return candidate;
 end if;
 select code into candidate from public.material_families where id=p_family_id;
 if candidate is not null then raise exception 'Family already exists'; end if;
 select greatest(p_local_floor::bigint,coalesce(max(substring(c from '[0-9]+$')::bigint),0)) into n
 from (select code as c from public.material_families union all select code from public.kalite_code_reservations) q
 where c ~ ('^SHD-'||tag||'-[0-9]{3,9}$');
 n:=n+1;
 if n>999999999 then raise exception 'Code range exhausted'; end if;
 candidate:='SHD-'||tag||'-'||lpad(n::text,greatest(3,length(n::text)),'0');
 insert into public.kalite_code_reservations(code,family_id) values(candidate,p_family_id);
 return candidate;
end $$;
revoke all on function public.reserve_kalite_code(text,uuid,integer) from public,anon;
grant execute on function public.reserve_kalite_code(text,uuid,integer) to authenticated,service_role;
create or replace function public.chido_kalite_family_guard() returns trigger
language plpgsql security invoker set search_path='' as $$
declare reserved_id uuid;
begin
 if tg_op='UPDATE' then
  if new.code is distinct from old.code or new.id is distinct from old.id or new.kind is distinct from old.kind then raise exception 'Kalite family identity is immutable'; end if;
  new.updated_at:=now();
 else
  if new.code ~ '^SHD-(FAB|WOD)-[0-9]{3,9}$' then
   perform pg_catalog.pg_advisory_xact_lock(48312071);
   select family_id into reserved_id from public.kalite_code_reservations where code=new.code;
   if reserved_id is not null and reserved_id<>new.id then raise exception 'Kalite code reserved for another family' using errcode='23505'; end if;
  end if;
 end if;
 return new;
end $$;
create trigger chido_kalite_family_guard before insert or update on public.material_families
for each row execute function public.chido_kalite_family_guard();
create or replace function public.chido_kalite_swatch_guard() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.code is distinct from old.code or new.id is distinct from old.id or new.family_id is distinct from old.family_id then raise exception 'Kalite swatch identity is immutable'; end if;
 new.updated_at:=now();return new;
end $$;
create trigger chido_kalite_swatch_guard before update on public.material_swatches
for each row execute function public.chido_kalite_swatch_guard();
-- Studio 3.10.2 already writes the thumbnail to asset_sync_manifest after upload.
-- Link only the exact canonical file of the matching family and owner.
create or replace function public.chido_kalite_manifest_link() returns trigger
language plpgsql security invoker set search_path='' as $$
declare f record; base text; n integer;
begin
 if new.entity_type<>'material_map' or new.storage_path !~ '/(thumbnail\.jpg|material\.json)$' then return new; end if;
 select mf.*,c.code as company_code into f from public.material_families mf left join public.companies c on c.id=mf.owner_company_id where mf.code=new.entity_code;
 if not found then return new; end if;
 if f.scope='shared' and new.company_code='SHARED' then base:='materials/shared/'||f.kind||'/'||f.code;
 elsif f.scope='company' and f.company_code=new.company_code then base:='materials/'||f.company_code||'/'||f.kind||'/'||f.code;
 else return new; end if;
 if new.storage_path=base||'/thumbnail.jpg' then
  select count(*)::integer into n from public.material_swatches where family_id=f.id and active and deleted_at is null;
  update public.material_families set palette_path=new.storage_path,palette_hash=new.file_hash,palette_count=case when n between 1 and 100 then n else null end
  where id=f.id and (palette_path,palette_hash,palette_count) is distinct from (new.storage_path,new.file_hash,case when n between 1 and 100 then n else null end);
 elsif new.storage_path=base||'/material.json' then
  update public.material_families set material_json_path=new.storage_path,material_json_hash=new.file_hash,kalite_revision=kalite_revision+1
  where id=f.id and (material_json_path,material_json_hash) is distinct from (new.storage_path,new.file_hash);
 end if;
 return new;
end $$;
create trigger chido_kalite_manifest_link after insert or update on public.asset_sync_manifest
for each row execute function public.chido_kalite_manifest_link();
-- Do not make the private bucket public. Only allow access via the same family
-- access model, and require an explicit company link for shared materials
-- for non-admin callers (matching existing application eligibility).
create policy chido_kalite_palette_read on storage.objects for select to authenticated using (
 bucket_id='chido-assets' and exists (
 select 1 from public.material_families f
 where f.active and (f.palette_path=objects.name or f.material_json_path=objects.name)
 and ((select public.chido_is_platform_admin()) or
 (f.scope='company' and public.chido_has_company_role(f.owner_company_id)) or
 (f.scope='shared' and exists(select 1 from public.company_materials cm where cm.family_id=f.id and public.chido_has_company_role(cm.company_id))))
 ));
