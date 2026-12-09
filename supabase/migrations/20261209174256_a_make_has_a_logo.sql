-- A car's make is a logo before it is a word.
--
-- The same as tesoro_brand_logos, one table over: the brand is who made the
-- diecast (Hot Wheels), the make is who made the car it is a model of (Ford).
-- A car's title can then show the Ford oval where it now prints "Ford".
--
-- The file goes in the car-photos bucket as a 200x72 WebP, like a brand logo;
-- only the URL lives here, with where the original came from.

create table if not exists public.tesoro_make_logos (
  -- lower(trim(make)), as brandKey() spells it.
  make text primary key,
  label text not null default '',
  image_url text not null,
  -- Where the logo came from (a Wikimedia Commons file page, usually), so a
  -- mark can be checked or replaced from its original.
  source text,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

comment on table public.tesoro_make_logos is
  'One logo per car make, uploaded in Settings > Metadata > Make logos. Keyed on the lower-cased make.';

alter table public.tesoro_make_logos enable row level security;

drop policy if exists "make logos are readable by everyone" on public.tesoro_make_logos;
create policy "make logos are readable by everyone"
  on public.tesoro_make_logos for select using (true);

drop policy if exists "make logos are written by admins" on public.tesoro_make_logos;
create policy "make logos are written by admins"
  on public.tesoro_make_logos for all
  using (public.is_tesoro_admin(auth.uid()))
  with check (public.is_tesoro_admin(auth.uid()));
