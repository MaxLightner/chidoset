-- The legacy fabric family was registered with a 35 cm tile, while the
-- authored furniture color UV contract and its textures are 70 x 70 cm.
-- Align the family metadata with the physical UV tile; do not add a second
-- runtime scale factor or rescale UVs again.
update public.material_families
set tile_cm = 70,
    updated_at = now()
where code = 'SHD-FAB-001'
  and tile_cm <> 70;
