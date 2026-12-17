-- One catalog contract. General sets are shared read-only; free products never require a set.
create or replace function private.chido_catalog_product_bridge() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.metadata->>'chido_placement_kind' in ('standalone','accessory') or nullif(btrim(new.set_name),'') is null then return new; end if;
 perform private.chido_ensure_catalog_membership(new);
 return new;
end $$;

-- Preserve records, GLBs, layouts and IDs. Only retire known category placeholders.
update public.products p
set metadata=coalesce(p.metadata,'{}'::jsonb)||jsonb_build_object('chido_placement_kind','standalone','catalog_category','bedroom'),set_name=null
where p.product_code='GEN-0033' and p.set_name='خواب' and p.status='requested';
update public.sets s set status='archived'
where s.company_id=(select id from public.companies where code='GEN')
 and s.auto_catalog_set and s.name in ('خواب','اداری','فرش','آباژور')
 and not exists(select 1 from public.layouts l where l.set_id=s.id)
 and not exists(select 1 from public.colorways cw where cw.set_id=s.id)
 and not exists(select 1 from public.set_products sp join public.products p on p.id=sp.product_id
   where sp.set_id=s.id and p.active and p.status='live' and coalesce(p.metadata->>'chido_placement_kind','set') not in ('standalone','accessory'));

drop policy if exists chido_general_published_sets_read on public.sets;
create policy chido_general_published_sets_read on public.sets for select to authenticated using (
 status='published' and company_id=(select id from public.companies where code='GEN')
 and exists(select 1 from public.company_memberships m where m.user_id=(select auth.uid()) and m.status='active' and public.chido_has_company_role(m.company_id))
);
drop policy if exists chido_general_published_set_products_read on public.set_products;
create policy chido_general_published_set_products_read on public.set_products for select to authenticated using (
 exists(select 1 from public.sets s join public.companies c on c.id=s.company_id where s.id=set_products.set_id and s.status='published' and c.code='GEN')
 and exists(select 1 from public.company_memberships m where m.user_id=(select auth.uid()) and m.status='active' and public.chido_has_company_role(m.company_id))
);
drop policy if exists chido_general_published_layouts_read on public.layouts;
create policy chido_general_published_layouts_read on public.layouts for select to authenticated using (
 status='published' and exists(select 1 from public.sets s join public.companies c on c.id=s.company_id where s.id=layouts.set_id and s.status='published' and c.code='GEN')
 and exists(select 1 from public.company_memberships m where m.user_id=(select auth.uid()) and m.status='active' and public.chido_has_company_role(m.company_id))
);
drop policy if exists chido_general_published_colorways_read on public.colorways;
create policy chido_general_published_colorways_read on public.colorways for select to authenticated using (
 status='published' and exists(select 1 from public.sets s join public.companies c on c.id=s.company_id where s.id=colorways.set_id and s.status='published' and c.code='GEN')
 and exists(select 1 from public.company_memberships m where m.user_id=(select auth.uid()) and m.status='active' and public.chido_has_company_role(m.company_id))
);

-- Same write authorization as the existing set/accessory placement RPC.
create or replace function public.chido_studio_place_standalone(p_product uuid,p_catalog_category text,p_expected_set text,p_expected_category text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare p public.products%rowtype; m jsonb; owner_id uuid;
begin
 if coalesce(auth.role(),'')<>'service_role' and not coalesce(public.chido_is_platform_admin(),false) then raise exception 'Platform administrator required' using errcode='42501';end if;
 if p_catalog_category is null or p_catalog_category not in ('living','bedroom','dining','office','accessories','other') then raise exception 'Invalid catalog category';end if;
 select * into p from public.products where id=p_product for update;
 if not found or p.status='archived' then raise exception 'Product not found or archived';end if;
 if p.set_name is distinct from p_expected_set or p.category is distinct from p_expected_category then raise exception 'Product placement changed; refresh catalog';end if;
 owner_id:=coalesce(p.company_id,(select id from public.companies where code='GEN'));
 if exists(select 1 from public.set_products sp join public.sets s on s.id=sp.set_id where sp.product_id=p.id and s.company_id<>owner_id) then raise exception 'Product has external assignments; resolve those first';end if;
 m:=coalesce(p.metadata,'{}'::jsonb)-'accessory_category'-'show_all_companies';
 if m->>'subcategory' in ('rug','lamp','vase','sculpture') then m:=m-'subcategory';end if;
 m:=m||jsonb_build_object('chido_placement_kind','standalone','catalog_category',p_catalog_category);
 delete from public.set_products where product_id=p.id;
 update public.products set set_name=null,metadata=m where id=p.id;
 return jsonb_build_object('id',p.id,'set_name',null,'category',p.category,'catalog_category',p_catalog_category);
end $$;
revoke all on function public.chido_studio_place_standalone(uuid,text,text,text) from public,anon;
grant execute on function public.chido_studio_place_standalone(uuid,text,text,text) to authenticated,service_role;
