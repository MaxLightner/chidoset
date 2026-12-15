-- Transitional catalog contract: sets.category is the display category;
-- products.category remains the geometry/asset classification.
create or replace function private.chido_catalog_category(label text, hint text)
returns text language sql immutable set search_path='' as $$
 select case
 when lower(trim(coalesce(hint,''))) in ('living','bedroom','dining','office','accessories','other') then lower(trim(hint))
 when coalesce(label,'') ~* '(متفرقه|other|misc)' or coalesce(hint,'') ~* 'متفرقه' then 'other'
 when coalesce(label,'') ~* '(خواب|تخت|پاتختی|bedroom)' or coalesce(hint,'') ~* 'خواب' then 'bedroom'
 when coalesce(label,'') ~* '(ناهار|نهار|غذاخوری|dining)' or coalesce(hint,'') ~* '(ناهار|نهار)' then 'dining'
 when coalesce(label,'') ~* '(اداری|office|workspace)' or coalesce(hint,'') ~* '(اداری|workspace)' then 'office'
 when coalesce(label,'') ~* '(اکسسوری|فرش|آباژور|چراغ|گلدان|دکوری|accessor|rug|lamp)' or coalesce(hint,'') ~* '(اکسسوری|decor|rugs|wall-art)' then 'accessories'
 when coalesce(label,'') ~* '(نشیمن|پذیرایی|مبلمان|مبل|living)' or coalesce(hint,'') ~* '(seating|low-tables|نشیمن|مبلمان)' then 'living'
 else 'other' end
$$;
alter table public.sets add column if not exists auto_catalog_set boolean not null default false;
update public.sets s set category=private.chido_catalog_category(s.name,
 case when s.category in ('عمومی','') then coalesce((select p.category from public.set_products sp join public.products p on p.id=sp.product_id where sp.set_id=s.id order by sp.sort_order limit 1),s.category) else s.category end)
 where s.category not in ('living','bedroom','dining','office','accessories','other');
alter table public.sets alter column category set default 'other';
create or replace function private.chido_normalize_catalog_set() returns trigger language plpgsql set search_path='' as $$
begin
 new.category:=private.chido_catalog_category(new.name,new.category);
 return new;
end $$;
drop trigger if exists chido_normalize_catalog_set on public.sets;
create trigger chido_normalize_catalog_set before insert or update of category on public.sets for each row execute function private.chido_normalize_catalog_set();
-- Keep existing links, including public models assigned to legacy demo companies.
-- Only link previously unassigned products. Never change product ownership or status.
create or replace function private.chido_ensure_catalog_membership(p public.products) returns void language plpgsql set search_path='' as $$
declare owner_id uuid; group_name text; group_category text; target_id uuid; target_status text;
begin
 if p.status='archived' then return; end if;
 if exists(select 1 from public.set_products sp where sp.product_id=p.id) then
   if p.status='live' and p.active then
     update public.sets s set status='published' where s.auto_catalog_set and s.status='draft' and exists(select 1 from public.set_products sp where sp.set_id=s.id and sp.product_id=p.id);
   end if;
   return;
 end if;
 owner_id:=p.company_id;
 if owner_id is null then select id into owner_id from public.companies where code='GEN'; end if;
 if owner_id is null then raise exception 'General library owner is missing'; end if;
 group_name:=coalesce(nullif(btrim(p.set_name),''),p.name||' ['||p.catalog_index::text||']');
 group_category:=private.chido_catalog_category(group_name,p.category);
 target_status:=case when p.status='live' and p.active then 'published' else 'draft' end;
 select id into target_id from public.sets where company_id=owner_id and name=group_name and status<>'archived';
 if target_id is null then
   if exists(select 1 from public.sets where company_id=owner_id and name=group_name) then group_name:=group_name||' ['||p.catalog_index::text||']'; end if;
   insert into public.sets(company_id,name,category,status,auto_catalog_set) values(owner_id,group_name,group_category,target_status,true)
   on conflict(company_id,name) do update set name=excluded.name returning id into target_id;
 end if;
 -- Existing empty legacy draft (for example a set defined before its products)
 -- becomes managed by the bridge, not an unrelated published set.
 update public.sets s set auto_catalog_set=true where s.id=target_id and s.status='draft' and not exists(select 1 from public.set_products sp where sp.set_id=s.id);
 insert into public.set_products(set_id,product_id,sort_order) values(target_id,p.id,coalesce((select max(sort_order)+1 from public.set_products where set_id=target_id),0)) on conflict do nothing;
 if target_status='published' then update public.sets set status='published' where id=target_id and auto_catalog_set and status='draft'; end if;
end $$;
do $$ declare p public.products; begin
 for p in select * from public.products where status<>'archived' order by case when status='live' and active then 0 else 1 end,catalog_index loop
  perform private.chido_ensure_catalog_membership(p);
 end loop;
end $$;
create or replace function private.chido_catalog_product_bridge() returns trigger language plpgsql set search_path='' as $$
begin
 perform private.chido_ensure_catalog_membership(new);
 return new;
end $$;
drop trigger if exists chido_catalog_product_bridge on public.products;
create trigger chido_catalog_product_bridge after insert or update of set_name,category,status,active on public.products for each row execute function private.chido_catalog_product_bridge();

