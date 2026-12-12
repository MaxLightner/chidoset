do $change$
declare src text:=pg_get_functiondef('private.chido_check_assigned_products()'::regprocedure);
needle text:='for idx in select key from jsonb_each(new.material_map) loop';
begin
 if position('تعداد قطعات معتبر نیست.' in src)>0 then return;end if;
 if position(needle in src)=0 then raise exception 'Unexpected validator revision';end if;
 execute replace(src,needle,$patch$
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
 $patch$);
end $change$;