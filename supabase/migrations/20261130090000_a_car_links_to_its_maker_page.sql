-- A catalogue car the maker-site job fetched or synced keeps the link to its
-- own product page on the maker's site, so the app can open it. Null for
-- everything else.
alter table public.tesoro_car_catalog
  add column if not exists maker_url text;
