alter table public.layouts add column scope_company_id uuid references public.companies(id);
create index layouts_scope_company_idx on public.layouts(scope_company_id,set_id);
alter policy chido_general_published_layouts_read on public.layouts using (scope_company_id is null and status='published' and exists(select 1 from public.sets s join public.companies c on c.id=s.company_id where s.id=layouts.set_id and s.status='published' and c.code='GEN') and exists(select 1 from public.company_memberships m where m.user_id=(select auth.uid()) and m.status='active' and public.chido_has_company_role(m.company_id)));
alter policy layouts_read_company on public.layouts using (public.chido_is_platform_admin() or (scope_company_id is null and exists(select 1 from public.sets s where s.id=layouts.set_id and (public.chido_is_company_admin(s.company_id) or (layouts.status='published' and public.chido_has_company_role(s.company_id))))) or (scope_company_id is not null and exists(select 1 from public.sets s join public.companies c on c.id=s.company_id where s.id=layouts.set_id and s.status='published' and c.code='GEN') and (public.chido_is_company_admin(scope_company_id) or (status='published' and public.chido_has_company_role(scope_company_id)))));
alter policy layouts_insert_company_admin on public.layouts with check (created_by=(select auth.uid()) and ((scope_company_id is null and exists(select 1 from public.sets s where s.id=layouts.set_id and public.chido_is_company_admin(s.company_id))) or (scope_company_id is not null and exists(select 1 from public.sets s join public.companies c on c.id=s.company_id where s.id=layouts.set_id and s.status='published' and c.code='GEN') and public.chido_is_company_admin(scope_company_id))));
alter policy layouts_update_company_admin on public.layouts using ((scope_company_id is null and exists(select 1 from public.sets s where s.id=layouts.set_id and public.chido_is_company_admin(s.company_id))) or (scope_company_id is not null and exists(select 1 from public.sets s join public.companies c on c.id=s.company_id where s.id=layouts.set_id and s.status='published' and c.code='GEN') and public.chido_is_company_admin(scope_company_id))) with check ((scope_company_id is null and exists(select 1 from public.sets s where s.id=layouts.set_id and public.chido_is_company_admin(s.company_id))) or (scope_company_id is not null and exists(select 1 from public.sets s join public.companies c on c.id=s.company_id where s.id=layouts.set_id and s.status='published' and c.code='GEN') and public.chido_is_company_admin(scope_company_id)));
alter policy layouts_delete_company_admin on public.layouts using ((scope_company_id is null and exists(select 1 from public.sets s where s.id=layouts.set_id and public.chido_is_company_admin(s.company_id))) or (scope_company_id is not null and exists(select 1 from public.sets s join public.companies c on c.id=s.company_id where s.id=layouts.set_id and s.status='published' and c.code='GEN') and public.chido_is_company_admin(scope_company_id)));
CREATE OR REPLACE FUNCTION private.chido_check_assigned_products()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare entry jsonb;idx text;
begin
 if new.status='archived' then return new;end if;
 if tg_table_name='layouts' then
  if new.scene_state is null then return new;end if;
  if jsonb_typeof(new.scene_state)<>'object' or jsonb_typeof(new.scene_state->'items') is distinct from 'array' then raise exception 'چیدمان معتبر نیست.' using errcode='23514';end if;
  if jsonb_array_length(new.scene_state->'items')>128 then raise exception 'تعداد محصولات چیدمان بیش از حد مجاز است.' using errcode='23514';end if;
  if new.scene_state->>'setPresetVersion' = '3' then
   if new.scene_state->>'referenceFrame' is distinct from 'set-controller'
    or jsonb_typeof(new.scene_state->'setControllers') is distinct from 'array' then
     raise exception 'مرجع ست در چیدمان موجود نیست.' using errcode='23514';
   end if;
   if jsonb_array_length(new.scene_state->'setControllers')<>1
    or new.scene_state->'setControllers'->0->>'setId' is distinct from new.set_id::text
    or coalesce(new.scene_state->'setControllers'->0->>'id','')='' then
     raise exception 'مرجع ست در چیدمان معتبر نیست.' using errcode='23514';
   end if;
   for entry in select value from jsonb_array_elements(new.scene_state->'items') loop
    idx=entry->>'index';
    if idx is null or idx!~'^[0-9]{1,10}$' or not exists (
      select 1 from public.products p join public.sets s on s.id=new.set_id
      where p.catalog_index::text=idx and p.active and (
       (p.status='live' and (p.company_id is null or p.company_id=coalesce(new.scope_company_id,s.company_id) or exists(select 1 from public.companies c where c.id=p.company_id and c.code='GEN')))
       or exists(select 1 from public.set_products sp where sp.set_id=s.id and sp.product_id=p.id and (p.company_id is null or p.company_id=coalesce(new.scope_company_id,s.company_id)))
      )
    ) then raise exception 'یکی از آبجکت‌های چیدمان در کتابخانه مجاز شرکت موجود نیست.' using errcode='23514';
    end if;
   end loop;
   return new;
  end if;
  for entry in select value from jsonb_array_elements(new.scene_state->'items') loop
   idx=entry->>'index';
   if idx is null or idx!~'^[0-9]{1,10}$' or not exists(select 1 from public.set_products sp join public.products p on p.id=sp.product_id where sp.set_id=new.set_id and p.catalog_index::text=idx and p.active) then raise exception 'محصول خارج از ست مجاز است.' using errcode='23514';end if;
  end loop;
 else
  if jsonb_typeof(new.material_map)<>'object' then raise exception 'رنگ‌بندی معتبر نیست.' using errcode='23514';end if;
  
 if new.material_map ? 'items' then
  if jsonb_typeof(new.material_map->'items') is distinct from 'array' or coalesce(new.material_map->>'version','') not in ('2','3') then raise exception 'ساختار رنگ‌بندی معتبر نیست.' using errcode='23514';end if;
  if jsonb_array_length(new.material_map->'items') not between 1 and 128 then raise exception 'تعداد قطعات معتبر نیست.' using errcode='23514';end if;
  for entry in select value from jsonb_array_elements(new.material_map->'items') loop
   idx=entry->>'index';
   if idx is null or idx !~ '^[0-9]{1,10}$' or not exists(select 1 from public.set_products sp join public.products p on p.id=sp.product_id where sp.set_id=new.set_id and p.catalog_index::text=idx and p.active) then raise exception 'قطعهٔ رنگ‌بندی متعلق به این ست نیست.' using errcode='23514';end if;
  end loop;
  return new;
 end if;
 for idx in select key from jsonb_each(new.material_map - array['defaultSetColorway','defaultSelectedAt','presetUpdatedAt']) loop
 
   if not exists(select 1 from public.set_products sp join public.products p on p.id=sp.product_id where sp.set_id=new.set_id and p.catalog_index::text=idx and p.active) then raise exception 'محصول رنگ‌بندی خارج از ست مجاز است.' using errcode='23514';end if;
  end loop;
 end if;
 return new;
end $function$;
CREATE OR REPLACE FUNCTION private.chido_limit_official_records()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_limit int;v_count int;
begin
 if new.status='archived' then return new;end if;
 perform 1 from public.sets where id=new.set_id for update;
 if tg_table_name='layouts' then
  select c.max_layouts_per_set into v_limit from public.sets s join public.companies c on c.id=s.company_id where s.id=new.set_id;
  if new.scope_company_id is not null then select max_layouts_per_set into v_limit from public.companies where id=new.scope_company_id; end if;
  select count(*) into v_count from public.layouts where set_id=new.set_id and scope_company_id is not distinct from new.scope_company_id and id<>new.id and status<>'archived';
 else
  select c.max_colorways_per_set into v_limit from public.sets s join public.companies c on c.id=s.company_id where s.id=new.set_id;
  select count(*) into v_count from public.colorways where set_id=new.set_id and id<>new.id and status<>'archived';
 end if;
 if v_count>=v_limit then raise exception 'ظرفیت رکوردهای رسمی این ست تکمیل شده است.' using errcode='23514';end if;
 return new;
end $function$;
