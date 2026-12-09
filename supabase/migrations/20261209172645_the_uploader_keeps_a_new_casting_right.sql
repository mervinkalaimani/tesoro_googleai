-- The person who filed a casting can keep correcting it for a day.
--
-- The catalogue is admin-only to edit (20260926091000), so a typo in a casting
-- somebody has just added stayed in the catalogue even after they fixed it on
-- their own car. Now:
--
-- * For the first 24 hours after an entry is filed, its uploader editing their
--   own linked car also corrects the entry. After that it is the admins' again.
-- * Get latest (admins, the Catalogue page) does the same for any age: every
--   entry takes its uploader's own car where that car changed after the entry.
--
-- Only the casting's description is copied: brand, make, model, variant,
-- colour, type, assortment, series, sub series, number, size, year, retail
-- price and rarity. A blank on the car is "not said", never a wipe. The name,
-- price paid, photos, status and the case a copy came in stay the car's own.

-- 1. One entry takes one car's description --------------------------------------

create or replace function public.tesoro_catalog_copy_from_car(
  _r public.tesoro_raw,
  _within interval default null
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  n integer;
begin
  with v as (
    select
      c.car_id,
      coalesce(nullif(btrim(_r."Brand"), ''), c.brand) as brand,
      coalesce(nullif(btrim(_r."Make"), ''), c.make) as make,
      coalesce(nullif(btrim(_r."Model"), ''), c.model) as model,
      coalesce(nullif(btrim(_r."Variant"), ''), c.variant) as variant,
      coalesce(nullif(btrim(_r."Colour"), ''), c.colour) as colour,
      coalesce(nullif(btrim(_r."Type"), ''), c.type) as type,
      coalesce(nullif(btrim(_r."Assortment"), ''), c.assortment) as assortment,
      coalesce(nullif(btrim(_r."Series"), ''), c.series) as series,
      coalesce(nullif(btrim(_r."Sub Series"), ''), c.sub_series) as sub_series,
      coalesce(nullif(btrim(_r."Car Number"), ''), c.car_number) as car_number,
      coalesce(nullif(btrim(_r."Size"), ''), c.size) as size,
      case when coalesce(_r."Year", 0) > 0 then trunc(_r."Year")::bigint::text else c.year end as year,
      case when coalesce(_r."MRP", 0) > 0 then _r."MRP"::numeric else c.mrp end as mrp,
      coalesce(nullif(btrim(_r."Rarity"), ''), c.rarity) as rarity
    from public.tesoro_car_catalog c
    where c.car_id = btrim(coalesce(_r."Catalog ID", ''))
      and c.created_by = _r.user_id
      and (_within is null or c.created_at > now() - _within)
  )
  update public.tesoro_car_catalog c set
    brand = v.brand, make = v.make, model = v.model, variant = v.variant,
    colour = v.colour, type = v.type, assortment = v.assortment, series = v.series,
    sub_series = v.sub_series, car_number = v.car_number, size = v.size,
    year = v.year, mrp = v.mrp, rarity = v.rarity,
    updated_by = _r.user_id
  from v
  where c.car_id = v.car_id
    and (c.brand, c.make, c.model, c.variant, c.colour, c.type, c.assortment, c.series,
         c.sub_series, c.car_number, c.size, c.year, c.mrp, c.rarity)
        is distinct from
        (v.brand, v.make, v.model, v.variant, v.colour, v.type, v.assortment, v.series,
         v.sub_series, v.car_number, v.size, v.year, v.mrp, v.rarity);
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

revoke all on function public.tesoro_catalog_copy_from_car(public.tesoro_raw, interval)
  from public, anon, authenticated;

-- 2. The uploader's own edit, in the first day -----------------------------------

create or replace function public.tesoro_raw_uploader_corrects_catalog()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- Only the owner editing their own car. A row rewritten by a catalogue edit
  -- (an admin's, or this one propagating) runs inside another trigger: skip it,
  -- or the two would bounce off each other.
  if pg_trigger_depth() > 1 or new.user_id is distinct from auth.uid() then
    return null;
  end if;
  perform public.tesoro_catalog_copy_from_car(new, interval '24 hours');
  return null;
end;
$$;

revoke all on function public.tesoro_raw_uploader_corrects_catalog() from public, anon, authenticated;

drop trigger if exists tesoro_raw_uploader_corrects_catalog on public.tesoro_raw;
create trigger tesoro_raw_uploader_corrects_catalog
  after update on public.tesoro_raw
  for each row
  when (
    old."Brand" is distinct from new."Brand" or old."Make" is distinct from new."Make"
    or old."Model" is distinct from new."Model" or old."Variant" is distinct from new."Variant"
    or old."Colour" is distinct from new."Colour" or old."Type" is distinct from new."Type"
    or old."Assortment" is distinct from new."Assortment" or old."Series" is distinct from new."Series"
    or old."Sub Series" is distinct from new."Sub Series" or old."Car Number" is distinct from new."Car Number"
    or old."Size" is distinct from new."Size" or old."Year" is distinct from new."Year"
    or old."MRP" is distinct from new."MRP" or old."Rarity" is distinct from new."Rarity"
  )
  execute function public.tesoro_raw_uploader_corrects_catalog();

-- 3. Get latest: every entry from its uploader's car, if that car is newer -------

create or replace function public.catalog_get_latest_from_uploaders()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r public.tesoro_raw;
  touched integer := 0;
begin
  if not public.is_tesoro_admin(auth.uid()) then
    raise exception 'Only an admin can refresh the catalogue from uploaders.';
  end if;

  -- The uploader's most recently changed copy of each entry they filed, when it
  -- changed after the entry did.
  for r in
    select distinct on (c.car_id) raw.*
    from public.tesoro_car_catalog c
    join public.tesoro_raw raw
      on btrim(coalesce(raw."Catalog ID", '')) = c.car_id
     and raw.user_id = c.created_by
    where raw.updated_at > coalesce(c.updated_at, c.created_at)
      and raw.archived_at is null
    order by c.car_id, raw.updated_at desc
  loop
    if public.tesoro_catalog_copy_from_car(r) then
      touched := touched + 1;
    end if;
  end loop;

  return touched;
end;
$$;

revoke all on function public.catalog_get_latest_from_uploaders() from public, anon;
grant execute on function public.catalog_get_latest_from_uploaders() to authenticated;
