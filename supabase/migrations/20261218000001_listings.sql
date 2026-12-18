-- NegosyoDepot listings: one shared table, seven typed detail tables, private media and a review queue.
--
-- Apply to NegosyoDepot's own Supabase project only (never FLAME PH's or MarketplacePH's).
-- Additive: creates new objects only. Inserts no listings, people or sample rows.
-- Roll back with supabase/rollbacks/20261218000001_listings.rollback.sql (only while no real listings exist).
--
-- Who is who
--   * Members sign in with FLAME PH. NegosyoDepot's server turns the session into a short-lived Supabase token whose
--     `sub` is the member's FLAME PH subject for this site, with role `authenticated`. There is no Supabase Auth user.
--   * Visitors who are not signed in use the publishable key only (role `anon`).
--   * Reviewers and admins are listed in public.listing_staff. Only the database owner (SQL editor / service role)
--     can add them. A token claim can never make someone staff.
--
-- Rules (row level security plus triggers; the tests in supabase/tests/listings_rls.sql check each one)
--   1. Anyone reads published listings (visibility `public`); signed-in members also read `members` listings.
--   2. Only the owner creates and edits a listing, and only while it is a draft.
--   3. Drafts and listings in review are seen only by the owner, the reviewer assigned to them, and admins.
--   4. Nothing becomes `published` without an approved review of its current content (even with the service role).
--   5. Nothing is deleted: owners close a listing instead.

create extension if not exists pgcrypto;

-- Private helpers live outside the API-exposed schemas.
create schema if not exists nd_private;
revoke all on schema nd_private from public;
grant usage on schema nd_private to anon, authenticated, service_role;

-- The signed-in member's FLAME PH subject, or null for visitors and the service role.
create or replace function nd_private.subject()
returns text
language sql
stable
set search_path = ''
as $$
  select case when (auth.jwt() ->> 'role') = 'authenticated'
              then nullif(btrim(auth.jwt() ->> 'sub'), '')
         end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Staff (reviewers and admins)
-- ---------------------------------------------------------------------------------------------------------------

create table public.listing_staff (
  subject text primary key check (char_length(subject) between 1 and 200),
  role text not null check (role in ('reviewer', 'admin')),
  active boolean not null default true,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function nd_private.staff_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.role from public.listing_staff s
  where s.subject = nd_private.subject() and s.active;
$$;

create or replace function nd_private.is_admin()
returns boolean
language sql
stable
set search_path = ''
as $$ select coalesce(nd_private.staff_role() = 'admin', false); $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Listings (shared fields)
-- ---------------------------------------------------------------------------------------------------------------

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  -- FLAME PH subject of the member who owns the listing. Set from the token; never editable.
  owner_subject text not null default nd_private.subject() check (char_length(owner_subject) between 1 and 200),
  -- The business on FLAME PH (from /api/ecosystem/my-businesses). NegosyoDepot does not copy business records.
  organization_ref text check (organization_ref is null or char_length(organization_ref) between 1 and 200),
  organization_name text check (organization_name is null or char_length(organization_name) between 2 and 160),
  listing_type text not null check (listing_type in (
    'franchise', 'business_package', 'business_for_sale', 'pasalo',
    'supplier_capability', 'service_package', 'buying_requirement'
  )),
  title text not null check (char_length(btrim(title)) between 5 and 120),
  summary text check (summary is null or char_length(summary) <= 600),
  category text not null check (category ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(category) <= 60),
  -- Philippine Standard Geographic Code (10 digits) of the main area, plus its name as shown to people.
  psgc_code text check (psgc_code is null or psgc_code ~ '^[0-9]{10}$'),
  area_name text check (area_name is null or char_length(area_name) between 2 and 120),
  area_level text check (area_level is null or area_level in ('national', 'region', 'province', 'city_municipality', 'barangay')),
  status text not null default 'draft' check (status in ('draft', 'in_review', 'published', 'paused', 'closed')),
  visibility text not null default 'public' check (visibility in ('public', 'members')),
  -- Goes up by one whenever anything people would see changes. A review approves one revision only.
  revision integer not null default 1 check (revision >= 1),
  published_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (area_level = 'national' or (psgc_code is null) = (area_level is null))
);

create index listings_discovery on public.listings (status, visibility, listing_type, category, published_at desc);
create index listings_area on public.listings (psgc_code) where status = 'published';
create index listings_owner on public.listings (owner_subject, status, updated_at desc);

-- ---------------------------------------------------------------------------------------------------------------
-- Review queue
-- ---------------------------------------------------------------------------------------------------------------

create table public.listing_reviews (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  revision integer not null check (revision >= 1),
  status text not null default 'pending' check (status in ('pending', 'approved', 'changes_requested', 'withdrawn')),
  submitted_by text not null,
  assigned_reviewer text references public.listing_staff(subject) on delete restrict,
  assigned_by text,
  assigned_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 2000),
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (status = 'withdrawn' or (status = 'pending') = (decided_at is null)),
  check (status <> 'approved' or (decided_by is not null and decided_by <> submitted_by)),
  check (status <> 'changes_requested' or (decision_note is not null and char_length(btrim(decision_note)) >= 5))
);

-- At most one open review per listing.
create unique index listing_reviews_one_pending on public.listing_reviews (listing_id) where status = 'pending';
create index listing_reviews_queue on public.listing_reviews (status, assigned_reviewer, created_at);

-- Security definer helpers so the listings and reviews policies can look at each other without recursion.
create or replace function nd_private.owns_listing(p_listing uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.listings l where l.id = p_listing and l.owner_subject = nd_private.subject());
$$;

create or replace function nd_private.is_assigned_reviewer(p_listing uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select nd_private.staff_role() is not null and exists (
    select 1 from public.listing_reviews r
    where r.listing_id = p_listing and r.status = 'pending' and r.assigned_reviewer = nd_private.subject()
  );
$$;

-- True when this visitor may see the listing (and so its details and photos).
create or replace function nd_private.can_read_listing(p_listing uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.listings l
    where l.id = p_listing and (
      (l.status = 'published' and (l.visibility = 'public' or nd_private.subject() is not null))
      or l.owner_subject = nd_private.subject()
      or (l.status = 'in_review' and nd_private.is_admin())
      or (l.status = 'in_review' and nd_private.is_assigned_reviewer(l.id))
    )
  );
$$;

-- True when this member may change the listing's content (owner, draft).
create or replace function nd_private.can_edit_listing(p_listing uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.listings l
    where l.id = p_listing and l.owner_subject = nd_private.subject() and l.status = 'draft'
  );
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Listing rules enforced for every writer
-- ---------------------------------------------------------------------------------------------------------------

create or replace function nd_private.listings_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  content_changed boolean;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'A new listing starts as a draft' using errcode = 'check_violation';
    end if;
    if nd_private.subject() is not null and new.owner_subject is distinct from nd_private.subject() then
      raise exception 'You can only create listings for yourself' using errcode = 'insufficient_privilege';
    end if;
    new.revision := 1;
    new.published_at := null;
    new.closed_at := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  if new.owner_subject is distinct from old.owner_subject or new.id is distinct from old.id
     or new.listing_type is distinct from old.listing_type or new.created_at is distinct from old.created_at then
    raise exception 'Owner, type and id cannot change' using errcode = 'check_violation';
  end if;

  content_changed := (new.title, new.summary, new.category, new.psgc_code, new.area_name, new.area_level,
                      new.visibility, new.organization_ref, new.organization_name)
                     is distinct from
                     (old.title, old.summary, old.category, old.psgc_code, old.area_name, old.area_level,
                      old.visibility, old.organization_ref, old.organization_name);

  if new.revision is distinct from old.revision then
    -- Only the detail/media triggers move the revision, by exactly one.
    if pg_trigger_depth() < 2 or new.revision <> old.revision + 1 then
      raise exception 'Revision is set by the database' using errcode = 'check_violation';
    end if;
  end if;

  if content_changed then
    if new.status <> 'draft' or old.status <> 'draft' then
      raise exception 'Move the listing back to draft before editing it' using errcode = 'check_violation';
    end if;
    new.revision := old.revision + 1;
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'draft' and new.status in ('in_review', 'closed'))
      or (old.status = 'in_review' and new.status in ('draft', 'published', 'closed'))
      or (old.status = 'published' and new.status in ('paused', 'draft', 'closed'))
      or (old.status = 'paused' and new.status in ('published', 'draft', 'closed'))
      or (old.status = 'closed' and new.status = 'draft')
    ) then
      raise exception 'A listing cannot go from % to %', old.status, new.status using errcode = 'check_violation';
    end if;

    if new.status = 'in_review' and not exists (
      select 1 from public.listing_reviews r
      where r.listing_id = new.id and r.status = 'pending' and r.revision = new.revision
    ) then
      raise exception 'Submit the listing for review to send it to the queue' using errcode = 'check_violation';
    end if;

    if new.status = 'published' and not exists (
      select 1 from public.listing_reviews r
      where r.listing_id = new.id and r.status = 'approved' and r.revision = new.revision
    ) then
      raise exception 'A listing is published only after a reviewer approves this version' using errcode = 'check_violation';
    end if;

    -- Leaving review other than by a reviewer's decision withdraws the open review.
    if old.status = 'in_review' then
      update public.listing_reviews set status = 'withdrawn'
      where listing_id = new.id and status = 'pending';
    end if;

    if new.status = 'published' and old.published_at is null then
      new.published_at := now();
    else
      new.published_at := old.published_at;
    end if;
    new.closed_at := case when new.status = 'closed' then now() else null end;
  else
    new.published_at := old.published_at;
    new.closed_at := old.closed_at;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger listings_guard
before insert or update on public.listings
for each row execute function nd_private.listings_guard();

create or replace function nd_private.no_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Listings data is never deleted; close the listing instead' using errcode = 'insufficient_privilege';
end;
$$;

create trigger listings_no_delete before delete on public.listings
for each row execute function nd_private.no_delete();

-- ---------------------------------------------------------------------------------------------------------------
-- Typed detail tables (one row per listing, matching listing_type). Money is in centavos.
-- Business-for-sale and pasalo rows hold teaser information only: no business name, address or documents.
-- Confidential details belong in a later NDA-gated deal room.
-- ---------------------------------------------------------------------------------------------------------------

create table public.listing_franchise (
  listing_id uuid primary key references public.listings(id) on delete restrict,
  brand_name text not null check (char_length(brand_name) between 2 and 120),
  franchise_fee_centavos bigint check (franchise_fee_centavos >= 0),
  total_investment_min_centavos bigint check (total_investment_min_centavos >= 0),
  total_investment_max_centavos bigint check (total_investment_max_centavos >= 0),
  royalty_percent numeric(5,2) check (royalty_percent between 0 and 100),
  marketing_fee_percent numeric(5,2) check (marketing_fee_percent between 0 and 100),
  contract_term_years integer check (contract_term_years between 1 and 50),
  year_started integer check (year_started between 1900 and 2100),
  outlets_operating integer check (outlets_operating >= 0),
  package_tiers jsonb not null default '[]'::jsonb check (jsonb_typeof(package_tiers) = 'array' and jsonb_array_length(package_tiers) <= 10),
  territory_note text check (char_length(territory_note) <= 1000),
  support_included text[] not null default '{}' check (cardinality(support_included) <= 20),
  requirements text check (char_length(requirements) <= 2000),
  check (total_investment_min_centavos is null or total_investment_max_centavos is null
         or total_investment_min_centavos <= total_investment_max_centavos)
);

create table public.listing_business_package (
  listing_id uuid primary key references public.listings(id) on delete restrict,
  package_kind text not null check (package_kind in ('food_cart', 'kiosk', 'stall', 'home_based', 'online', 'mobile', 'other')),
  price_min_centavos bigint check (price_min_centavos >= 0),
  price_max_centavos bigint check (price_max_centavos >= 0),
  inclusions text[] not null default '{}' check (cardinality(inclusions) <= 30),
  space_needed text check (char_length(space_needed) <= 300),
  setup_days integer check (setup_days between 0 and 365),
  training_included boolean not null default false,
  check (price_min_centavos is null or price_max_centavos is null or price_min_centavos <= price_max_centavos)
);

create table public.listing_business_for_sale (
  listing_id uuid primary key references public.listings(id) on delete restrict,
  industry text not null check (char_length(industry) between 2 and 80),
  asking_price_min_centavos bigint check (asking_price_min_centavos >= 0),
  asking_price_max_centavos bigint check (asking_price_max_centavos >= 0),
  years_operating integer check (years_operating between 0 and 200),
  employees_band text check (employees_band in ('none', '1-4', '5-9', '10-49', '50-99', '100+')),
  monthly_sales_band text check (monthly_sales_band in ('under_50k', '50k_200k', '200k_500k', '500k_1m', '1m_3m', 'over_3m', 'not_shared')),
  reason_for_selling text check (char_length(reason_for_selling) <= 500),
  included_assets text[] not null default '{}' check (cardinality(included_assets) <= 30),
  teaser text check (char_length(teaser) <= 1500),
  check (asking_price_min_centavos is null or asking_price_max_centavos is null
         or asking_price_min_centavos <= asking_price_max_centavos)
);

create table public.listing_pasalo (
  listing_id uuid primary key references public.listings(id) on delete restrict,
  transfer_kind text not null check (transfer_kind in ('lease', 'franchise_slot', 'equipment', 'stall_or_unit', 'vehicle', 'other')),
  transfer_fee_centavos bigint check (transfer_fee_centavos >= 0),
  monthly_obligation_centavos bigint check (monthly_obligation_centavos >= 0),
  remaining_term_months integer check (remaining_term_months between 0 and 600),
  -- Whether the lessor, franchisor or lender has been asked to allow the transfer, as the owner states it.
  consent_status text not null default 'not_asked' check (consent_status in ('not_asked', 'pending', 'given', 'not_needed')),
  included_items text[] not null default '{}' check (cardinality(included_items) <= 30),
  notes text check (char_length(notes) <= 1500)
);

create table public.listing_supplier_capability (
  listing_id uuid primary key references public.listings(id) on delete restrict,
  capability_kind text not null check (capability_kind in ('manufacturer', 'toll_manufacturer', 'oem', 'wholesaler', 'distributor', 'importer', 'other')),
  product_lines text[] not null default '{}' check (cardinality(product_lines) <= 30),
  -- [{ "min_qty": 100, "unit": "pcs", "unit_price_centavos": 4500 }, ...], at most 10 tiers.
  moq_price_tiers jsonb not null default '[]'::jsonb check (jsonb_typeof(moq_price_tiers) = 'array' and jsonb_array_length(moq_price_tiers) <= 10),
  min_order_qty integer check (min_order_qty >= 1),
  min_order_unit text check (char_length(min_order_unit) <= 30),
  lead_time_days integer check (lead_time_days between 0 and 365),
  monthly_capacity_note text check (char_length(monthly_capacity_note) <= 300),
  samples_available boolean not null default false,
  -- Owner-stated, shown as "stated by the supplier" until documents are reviewed.
  certifications_stated text[] not null default '{}' check (cardinality(certifications_stated) <= 20),
  delivery_areas text[] not null default '{}' check (cardinality(delivery_areas) <= 50)
);

create table public.listing_service_package (
  listing_id uuid primary key references public.listings(id) on delete restrict,
  service_kind text not null check (char_length(service_kind) between 2 and 80),
  scope_summary text not null check (char_length(scope_summary) between 10 and 1500),
  deliverables text[] not null default '{}' check (cardinality(deliverables) <= 20),
  price_centavos bigint check (price_centavos >= 0),
  price_is_starting boolean not null default false,
  turnaround_days integer check (turnaround_days between 0 and 365),
  journey_stage text check (journey_stage in ('discover', 'qualify', 'connect', 'deal', 'grow')),
  delivery_mode text not null default 'either' check (delivery_mode in ('online', 'on_site', 'either'))
);

create table public.listing_buying_requirement (
  listing_id uuid primary key references public.listings(id) on delete restrict,
  item_needed text not null check (char_length(item_needed) between 2 and 200),
  quantity numeric(14,2) check (quantity > 0),
  unit text check (char_length(unit) <= 30),
  target_price_min_centavos bigint check (target_price_min_centavos >= 0),
  target_price_max_centavos bigint check (target_price_max_centavos >= 0),
  frequency text not null default 'one_time' check (frequency in ('one_time', 'weekly', 'monthly', 'quarterly', 'as_needed')),
  needed_by date,
  quotes_close_at timestamptz,
  delivery_psgc_code text check (delivery_psgc_code is null or delivery_psgc_code ~ '^[0-9]{10}$'),
  specifications text check (char_length(specifications) <= 2000),
  check (target_price_min_centavos is null or target_price_max_centavos is null
         or target_price_min_centavos <= target_price_max_centavos)
);

-- Detail and media changes: owner only, draft only, type must match, and the listing's revision moves on.
create or replace function nd_private.listing_child_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid := case when tg_op = 'DELETE' then old.listing_id else new.listing_id end;
  l public.listings%rowtype;
begin
  if tg_op = 'UPDATE' and new.listing_id is distinct from old.listing_id then
    raise exception 'A detail row cannot move to another listing' using errcode = 'check_violation';
  end if;
  select * into l from public.listings where id = target;
  if not found then
    raise exception 'Listing not found' using errcode = 'foreign_key_violation';
  end if;
  if l.status <> 'draft' then
    raise exception 'Move the listing back to draft before editing it' using errcode = 'check_violation';
  end if;
  if tg_argv[0] <> 'media' and tg_argv[0] <> l.listing_type then
    raise exception 'This is a % listing, not %', l.listing_type, tg_argv[0] using errcode = 'check_violation';
  end if;
  update public.listings set revision = revision + 1 where id = target;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['franchise', 'business_package', 'business_for_sale', 'pasalo',
                           'supplier_capability', 'service_package', 'buying_requirement'] loop
    execute format(
      'create trigger listing_%1$s_guard before insert or update or delete on public.listing_%1$s
         for each row execute function nd_private.listing_child_guard(%1$L)', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Media: rows here, files in the private `listing-media` bucket under <listing id>/<file name>.
-- The site serves photos through short-lived signed URLs; the bucket is never public.
-- ---------------------------------------------------------------------------------------------------------------

create table public.listing_media (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  object_path text not null unique check (object_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$'),
  media_kind text not null default 'photo' check (media_kind in ('photo', 'floor_plan', 'brochure_cover')),
  alt_text text not null check (char_length(btrim(alt_text)) between 3 and 200),
  sort_order integer not null default 0 check (sort_order between 0 and 50),
  width integer check (width between 1 and 8000),
  height integer check (height between 1 and 8000),
  created_at timestamptz not null default now(),
  check (split_part(object_path, '/', 1) = listing_id::text)
);

create index listing_media_listing on public.listing_media (listing_id, sort_order);

create trigger listing_media_guard before insert or update or delete on public.listing_media
for each row execute function nd_private.listing_child_guard('media');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-media', 'listing-media', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function nd_private.listing_of_object(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

create policy "listing media: read when the listing is readable"
on storage.objects for select to anon, authenticated
using (bucket_id = 'listing-media' and nd_private.can_read_listing(nd_private.listing_of_object(name)));

create policy "listing media: owner uploads to a draft"
on storage.objects for insert to authenticated
with check (bucket_id = 'listing-media' and nd_private.can_edit_listing(nd_private.listing_of_object(name)));

create policy "listing media: owner replaces in a draft"
on storage.objects for update to authenticated
using (bucket_id = 'listing-media' and nd_private.can_edit_listing(nd_private.listing_of_object(name)))
with check (bucket_id = 'listing-media' and nd_private.can_edit_listing(nd_private.listing_of_object(name)));

-- No delete policy on storage objects: files stay until an admin removes them through the dashboard.

-- ---------------------------------------------------------------------------------------------------------------
-- Review queue functions (the only way to submit, assign and decide)
-- ---------------------------------------------------------------------------------------------------------------

create or replace function public.submit_listing_for_review(p_listing uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  l public.listings%rowtype;
  review_id uuid;
begin
  select * into l from public.listings where id = p_listing for update;
  if not found or me is null or l.owner_subject <> me then
    raise exception 'Only the owner can submit this listing' using errcode = 'insufficient_privilege';
  end if;
  if l.status <> 'draft' then
    raise exception 'Only a draft can be submitted for review' using errcode = 'check_violation';
  end if;
  insert into public.listing_reviews (listing_id, revision, submitted_by)
  values (l.id, l.revision, me) returning id into review_id;
  update public.listings set status = 'in_review' where id = l.id;
  return review_id;
end;
$$;

create or replace function public.assign_listing_review(p_review uuid, p_reviewer text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.listing_reviews%rowtype;
begin
  if not nd_private.is_admin() then
    raise exception 'Only an admin can assign reviews' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.listing_reviews where id = p_review for update;
  if not found or r.status <> 'pending' then
    raise exception 'This review is not open' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.listing_staff s where s.subject = p_reviewer and s.active) then
    raise exception 'That person is not an active reviewer' using errcode = 'check_violation';
  end if;
  if p_reviewer = r.submitted_by then
    raise exception 'Nobody reviews their own listing' using errcode = 'check_violation';
  end if;
  update public.listing_reviews
  set assigned_reviewer = p_reviewer, assigned_by = nd_private.subject(), assigned_at = now()
  where id = p_review;
end;
$$;

create or replace function public.decide_listing_review(p_review uuid, p_decision text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  r public.listing_reviews%rowtype;
  l public.listings%rowtype;
begin
  if p_decision not in ('approved', 'changes_requested') then
    raise exception 'Decision must be approved or changes_requested' using errcode = 'check_violation';
  end if;
  select * into r from public.listing_reviews where id = p_review for update;
  if not found or r.status <> 'pending' then
    raise exception 'This review is not open' using errcode = 'check_violation';
  end if;
  if me is null or r.assigned_reviewer is distinct from me or nd_private.staff_role() is null then
    raise exception 'Only the assigned reviewer can decide' using errcode = 'insufficient_privilege';
  end if;
  select * into l from public.listings where id = r.listing_id for update;
  if l.status <> 'in_review' or l.revision <> r.revision then
    raise exception 'The listing changed after it was submitted' using errcode = 'check_violation';
  end if;
  update public.listing_reviews
  set status = p_decision, decision_note = nullif(btrim(p_note), ''), decided_by = me, decided_at = now()
  where id = p_review;
  update public.listings
  set status = case when p_decision = 'approved' then 'published' else 'draft' end
  where id = l.id;
end;
$$;

-- Reviews cannot be changed or removed except through the functions above.
create or replace function nd_private.reviews_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Reviews are kept as a record' using errcode = 'insufficient_privilege';
  end if;
  if new.listing_id is distinct from old.listing_id or new.revision is distinct from old.revision
     or new.submitted_by is distinct from old.submitted_by or new.created_at is distinct from old.created_at then
    raise exception 'Review history cannot be rewritten' using errcode = 'check_violation';
  end if;
  if old.status <> 'pending' then
    raise exception 'A closed review cannot change' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger listing_reviews_guard before update or delete on public.listing_reviews
for each row execute function nd_private.reviews_guard();

-- What reviewers and admins work from. security_invoker, so the reviews policies below decide the rows.
create view public.listing_review_queue
with (security_invoker = true)
as
select r.id as review_id, r.status as review_status, r.revision, r.assigned_reviewer, r.assigned_at, r.created_at as submitted_at,
       l.id as listing_id, l.listing_type, l.title, l.category, l.area_name, l.visibility, l.organization_name
from public.listing_reviews r
join public.listings l on l.id = r.listing_id
where r.status = 'pending';

-- ---------------------------------------------------------------------------------------------------------------
-- Row level security and grants
-- ---------------------------------------------------------------------------------------------------------------

alter table public.listing_staff enable row level security;
alter table public.listings enable row level security;
alter table public.listing_reviews enable row level security;
alter table public.listing_media enable row level security;
alter table public.listing_franchise enable row level security;
alter table public.listing_business_package enable row level security;
alter table public.listing_business_for_sale enable row level security;
alter table public.listing_pasalo enable row level security;
alter table public.listing_supplier_capability enable row level security;
alter table public.listing_service_package enable row level security;
alter table public.listing_buying_requirement enable row level security;

-- Staff: a staff member sees their own row; admins see everyone. Changes only through the SQL editor.
create policy "staff: self or admin" on public.listing_staff for select to authenticated
using (subject = nd_private.subject() or nd_private.is_admin());

create policy "listings: read published, own, or assigned" on public.listings for select to anon, authenticated
using (
  (status = 'published' and (visibility = 'public' or nd_private.subject() is not null))
  or owner_subject = nd_private.subject()
  or (status = 'in_review' and (nd_private.is_admin() or nd_private.is_assigned_reviewer(id)))
);

create policy "listings: owner creates" on public.listings for insert to authenticated
with check (owner_subject = nd_private.subject() and status = 'draft');

create policy "listings: owner edits" on public.listings for update to authenticated
using (owner_subject = nd_private.subject())
with check (owner_subject = nd_private.subject());

create policy "reviews: owner, assigned reviewer or admin" on public.listing_reviews for select to authenticated
using (nd_private.owns_listing(listing_id) or assigned_reviewer = nd_private.subject() or nd_private.is_admin());

create policy "media: read with the listing" on public.listing_media for select to anon, authenticated
using (nd_private.can_read_listing(listing_id));
create policy "media: owner adds to a draft" on public.listing_media for insert to authenticated
with check (nd_private.can_edit_listing(listing_id));
create policy "media: owner edits in a draft" on public.listing_media for update to authenticated
using (nd_private.can_edit_listing(listing_id)) with check (nd_private.can_edit_listing(listing_id));
create policy "media: owner removes from a draft" on public.listing_media for delete to authenticated
using (nd_private.can_edit_listing(listing_id));

do $$
declare
  t text;
begin
  foreach t in array array['franchise', 'business_package', 'business_for_sale', 'pasalo',
                           'supplier_capability', 'service_package', 'buying_requirement'] loop
    execute format('create policy "details: read with the listing" on public.listing_%s for select to anon, authenticated
                      using (nd_private.can_read_listing(listing_id))', t);
    execute format('create policy "details: owner adds to a draft" on public.listing_%s for insert to authenticated
                      with check (nd_private.can_edit_listing(listing_id))', t);
    execute format('create policy "details: owner edits a draft" on public.listing_%s for update to authenticated
                      using (nd_private.can_edit_listing(listing_id)) with check (nd_private.can_edit_listing(listing_id))', t);
    execute format('revoke all on public.listing_%s from anon, authenticated', t);
    execute format('grant select on public.listing_%s to anon', t);
    execute format('grant select, insert, update on public.listing_%s to authenticated', t);
  end loop;
end;
$$;

revoke all on public.listing_staff, public.listings, public.listing_reviews, public.listing_media,
  public.listing_review_queue from anon, authenticated;
grant select on public.listings, public.listing_media to anon;
grant select on public.listing_staff, public.listing_reviews, public.listing_review_queue to authenticated;
grant select, insert, update on public.listings to authenticated;
grant select, insert, update, delete on public.listing_media to authenticated;

revoke all on all functions in schema nd_private from public;
grant execute on all functions in schema nd_private to anon, authenticated, service_role;
revoke all on function public.submit_listing_for_review(uuid) from public, anon;
revoke all on function public.assign_listing_review(uuid, text) from public, anon;
revoke all on function public.decide_listing_review(uuid, text, text) from public, anon;
grant execute on function public.submit_listing_for_review(uuid) to authenticated;
grant execute on function public.assign_listing_review(uuid, text) to authenticated;
grant execute on function public.decide_listing_review(uuid, text, text) to authenticated;
