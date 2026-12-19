-- Business sale and pasalo: anonymous teasers, an in-app NDA, and deal room requests the seller approves one by one.
-- Adds to 20261218000001_listings.sql and 20261219000001_franchise.sql; changes nothing that exists for other
-- listing types.
--
-- 1. Teasers stay anonymous: a business-for-sale or pasalo listing can never carry a business name or FLAME PH
--    business link (both columns are public). It only shows category, city or province, revenue band, years operating,
--    reason category and what is included. A reviewer checks the words before it is published.
-- 2. deal_nda_terms: the exact NDA text a buyer accepts, kept by version so every acceptance points at the words.
-- 3. deal_rooms: one row per buyer and listing. A signed-in buyer accepts the NDA and asks; the seller approves or
--    declines each buyer. Only the two of them see the row. Changes go through functions, never direct writes.
-- 4. deal_room_events: the timeline of each room (append only).
--
-- No payments, no documents yet (the deal room contents come in the next migration). Nothing is deleted.
-- Rollback: supabase/rollbacks/20261220000001_business_sale.rollback.sql (only while no deal rooms exist).

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Anonymous teasers
-- ---------------------------------------------------------------------------------------------------------------

alter table public.listing_business_for_sale
  add column reason_category text check (reason_category in (
    'retiring', 'relocating', 'new_venture', 'health_or_family', 'partner_exit', 'not_enough_time', 'other'));

-- A sale or pasalo listing never shows who the seller is. organization_* are readable by visitors, so they stay empty.
create or replace function nd_private.sale_listing_anonymous()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.listing_type in ('business_for_sale', 'pasalo')
     and (new.organization_ref is not null or new.organization_name is not null) then
    raise exception 'A business for sale stays anonymous: remove the business name' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger listings_sale_anonymous before insert or update on public.listings
for each row execute function nd_private.sale_listing_anonymous();

-- What is still missing from a business-for-sale teaser (empty when complete).
create or replace function nd_private.sale_teaser_missing(p_listing uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.listing_id is null then array['teaser details'] else array_remove(array[
    case when nullif(btrim(l.area_name), '') is null then 'city or province' end,
    case when s.monthly_sales_band is null then 'revenue band' end,
    case when s.years_operating is null then 'years operating' end,
    case when s.reason_category is null then 'reason for selling' end,
    case when cardinality(s.included_assets) = 0 then 'what is included' end
  ], null) end
  from public.listings l
  left join public.listing_business_for_sale s on s.listing_id = l.id
  where l.id = p_listing;
$$;

create or replace function nd_private.sale_review_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  missing text[];
begin
  if (select listing_type from public.listings where id = new.listing_id) = 'business_for_sale' then
    missing := nd_private.sale_teaser_missing(new.listing_id);
    if cardinality(missing) > 0 then
      raise exception 'Finish the teaser first: %', array_to_string(missing, ', ') using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger listing_reviews_sale_teaser before insert on public.listing_reviews
for each row execute function nd_private.sale_review_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. NDA text, by version (read by everyone, changed by nobody)
-- ---------------------------------------------------------------------------------------------------------------

create table public.deal_nda_terms (
  version text primary key check (version ~ '^nd-nda-[0-9]{4}-[0-9]{2}-v[0-9]+$'),
  title text not null check (char_length(title) between 5 and 120),
  body text not null check (char_length(body) between 100 and 6000),
  is_current boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index deal_nda_terms_one_current on public.deal_nda_terms (is_current) where is_current;

insert into public.deal_nda_terms (version, title, body, is_current) values (
  'nd-nda-2026-12-v1',
  'Confidentiality promise for a business sale',
  'By asking for this deal room, I promise the seller that:
1. I will use what I see in the deal room only to decide whether to buy this business.
2. I will not share the business name, location, documents, numbers or the seller''s details with anyone, except my own lawyer, accountant, lender or business partner who needs them for this decision and who keeps them private too.
3. I will not contact the business''s staff, suppliers, customers or landlord about the sale without the seller''s written OK.
4. I will not copy, download for other uses, or post the documents anywhere.
5. If I decide not to buy, I will stop using the information and delete any copies I made.
6. This promise lasts for two years from today, even if I do not buy.
NegosyoDepot records the date and time I accepted this promise. It is a plain-words promise between me and the seller, not legal advice. Either of us may ask for a formal NDA prepared by a lawyer before sharing more.',
  true
);

create or replace function nd_private.nda_terms_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'NDA versions are kept as a record' using errcode = 'insufficient_privilege';
  end if;
  if new.version is distinct from old.version or new.title is distinct from old.title or new.body is distinct from old.body then
    raise exception 'An NDA version cannot be rewritten; add a new version' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger deal_nda_terms_guard before update or delete on public.deal_nda_terms
for each row execute function nd_private.nda_terms_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Deal rooms: requests, approvals, and who is in
-- ---------------------------------------------------------------------------------------------------------------

create table public.deal_rooms (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  buyer_subject text not null check (char_length(buyer_subject) between 1 and 200),
  owner_subject text not null check (char_length(owner_subject) between 1 and 200),
  status text not null default 'requested' check (status in ('requested', 'approved', 'declined', 'withdrawn', 'closed')),
  nda_version text not null references public.deal_nda_terms(version) on delete restrict,
  nda_accepted_at timestamptz not null default now(),
  -- What the buyer told the seller (typed by the buyer).
  intro text not null check (char_length(btrim(intro)) between 20 and 1000),
  budget_band text check (budget_band in ('under_500k', '500k_1m', '1m_3m', '3m_10m', 'over_10m', 'not_shared')),
  timeline text check (timeline in ('now', '3_months', '6_months', '12_months', 'exploring')),
  -- The seller's answer, shown to the buyer.
  decision_note text check (char_length(decision_note) <= 500),
  decided_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (buyer_subject <> owner_subject)
);

create index deal_rooms_owner on public.deal_rooms (owner_subject, status, created_at desc);
create index deal_rooms_buyer on public.deal_rooms (buyer_subject, created_at desc);
-- One open request or room per buyer and listing.
create unique index deal_rooms_one_open on public.deal_rooms (listing_id, buyer_subject) where status in ('requested', 'approved');

-- The room's timeline. Written only by this migration's functions and triggers.
create table public.deal_room_events (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.deal_rooms(id) on delete restrict,
  kind text not null check (kind in (
    'requested', 'approved', 'declined', 'withdrawn', 'closed',
    'document_added', 'document_withdrawn', 'document_opened',
    'item_added', 'item_ticked', 'item_unticked',
    'question', 'answer',
    'offer_made', 'offer_accepted', 'offer_declined', 'offer_withdrawn')),
  by_side text check (by_side in ('seller', 'buyer')),
  detail text check (char_length(detail) <= 300),
  at timestamptz not null default now()
);
create index deal_room_events_room on public.deal_room_events (room_id, at);

-- Which side the signed-in member is on in a room: 'seller', 'buyer', or null. Buyers count only once approved
-- (`approved_only`), so a buyer whose request is waiting or declined sees the request but nothing inside the room.
create or replace function nd_private.deal_side(p_room uuid, approved_only boolean default true)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when nd_private.subject() is null then null
    when r.owner_subject = nd_private.subject() then 'seller'
    when r.buyer_subject = nd_private.subject() and (not approved_only or r.status = 'approved') then 'buyer'
  end
  from public.deal_rooms r where r.id = p_room;
$$;

create or replace function nd_private.log_deal_event(p_room uuid, p_kind text, p_side text, p_detail text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.deal_room_events (room_id, kind, by_side, detail) values (p_room, p_kind, p_side, left(p_detail, 300));
$$;

-- A signed-in buyer accepts the current NDA and asks the seller for the deal room.
create or replace function public.request_deal_room(
  p_listing uuid, p_nda_version text, p_intro text, p_budget_band text default null, p_timeline text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  l public.listings%rowtype;
  room uuid;
begin
  if me is null then
    raise exception 'Sign in to ask for the deal room' using errcode = 'insufficient_privilege';
  end if;
  select * into l from public.listings where id = p_listing;
  if not found or l.listing_type not in ('business_for_sale', 'pasalo') or l.status <> 'published' then
    raise exception 'This business is not open for deal room requests' using errcode = 'check_violation';
  end if;
  if l.owner_subject = me then
    raise exception 'This is your own listing' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.deal_nda_terms t where t.version = p_nda_version and t.is_current) then
    raise exception 'Read and accept the current NDA first' using errcode = 'check_violation';
  end if;
  insert into public.deal_rooms (listing_id, buyer_subject, owner_subject, nda_version, intro, budget_band, timeline)
  values (l.id, me, l.owner_subject, p_nda_version, btrim(p_intro), p_budget_band, p_timeline)
  returning id into room;
  perform nd_private.log_deal_event(room, 'requested', 'buyer', 'Accepted NDA ' || p_nda_version);
  return room;
end;
$$;

-- The seller approves or declines a request, or closes a room. The buyer withdraws.
create or replace function public.decide_deal_room(p_room uuid, p_decision text, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := nd_private.subject();
  r public.deal_rooms%rowtype;
  side text;
begin
  select * into r from public.deal_rooms where id = p_room for update;
  side := case when not found or me is null then null when r.owner_subject = me then 'seller' when r.buyer_subject = me then 'buyer' end;
  if side is null then
    raise exception 'This deal room could not be found' using errcode = 'insufficient_privilege';
  end if;
  if not (
    (side = 'seller' and r.status = 'requested' and p_decision in ('approved', 'declined'))
    or (side = 'seller' and r.status = 'approved' and p_decision = 'closed')
    or (side = 'buyer' and r.status in ('requested', 'approved') and p_decision = 'withdrawn')
  ) then
    raise exception 'A deal room cannot go from % to % this way', r.status, p_decision using errcode = 'check_violation';
  end if;
  update public.deal_rooms set
    status = p_decision,
    decision_note = case when side = 'seller' then coalesce(nullif(btrim(left(p_note, 500)), ''), decision_note) else decision_note end,
    decided_at = case when p_decision in ('approved', 'declined') then now() else decided_at end,
    closed_at = case when p_decision in ('closed', 'withdrawn') then now() else closed_at end,
    updated_at = now()
  where id = r.id;
  perform nd_private.log_deal_event(r.id, p_decision, side, null);
  return p_decision;
end;
$$;

-- Rooms and their timeline are never changed directly or deleted.
create or replace function nd_private.deal_no_direct_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Deal room records are kept; close the room instead' using errcode = 'insufficient_privilege';
  end if;
  if current_user in ('anon', 'authenticated') then
    raise exception 'Use the deal room actions to change this' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger deal_rooms_guard before update or delete on public.deal_rooms
for each row execute function nd_private.deal_no_direct_change();
create trigger deal_room_events_guard before update or delete on public.deal_room_events
for each row execute function nd_private.deal_no_direct_change();

-- The listing a room is about, for the two people in that room (the buyer keeps seeing it after the listing closes).
create or replace function nd_private.deal_listing(p_room uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', l.id, 'title', l.title, 'category', l.category, 'area_name', l.area_name,
                            'listing_type', l.listing_type, 'status', l.status)
  from public.deal_rooms r join public.listings l on l.id = r.listing_id
  where r.id = p_room and nd_private.subject() is not null
    and (r.owner_subject = nd_private.subject() or r.buyer_subject = nd_private.subject());
$$;

-- Each member's rooms, on both sides, with the listing and which side they are on.
create view public.my_deal_rooms
with (security_invoker = true)
as
select r.id, r.listing_id, r.status, r.nda_version, r.nda_accepted_at, r.intro, r.budget_band, r.timeline,
       r.decision_note, r.decided_at, r.closed_at, r.created_at, r.updated_at,
       nd_private.deal_side(r.id, false) as side,
       nd_private.deal_listing(r.id) as listing
from public.deal_rooms r;  -- row level security on deal_rooms keeps it to the member's own rooms

alter table public.deal_nda_terms enable row level security;
alter table public.deal_rooms enable row level security;
alter table public.deal_room_events enable row level security;

create policy "nda terms: everyone reads" on public.deal_nda_terms for select to anon, authenticated using (true);

create policy "deal rooms: buyer or seller reads" on public.deal_rooms for select to authenticated
using (nd_private.subject() is not null and (buyer_subject = nd_private.subject() or owner_subject = nd_private.subject()));

-- The buyer sees the room's timeline only once approved; the seller always.
create policy "deal room events: inside the room" on public.deal_room_events for select to authenticated
using (nd_private.deal_side(room_id) is not null);

revoke all on public.deal_nda_terms, public.deal_rooms, public.deal_room_events, public.my_deal_rooms from anon, authenticated;
grant select on public.deal_nda_terms to anon, authenticated;
-- Subjects stay out of what members read: the view and these columns are enough for the pages.
grant select (id, listing_id, status, nda_version, nda_accepted_at, intro, budget_band, timeline, decision_note,
              decided_at, closed_at, created_at, updated_at) on public.deal_rooms to authenticated;
grant select on public.deal_room_events, public.my_deal_rooms to authenticated;

revoke all on all functions in schema nd_private from public;
grant execute on all functions in schema nd_private to anon, authenticated, service_role;
-- Only this migration's functions write the timeline.
revoke execute on function nd_private.log_deal_event(uuid, text, text, text) from anon, authenticated;
revoke all on function public.request_deal_room(uuid, text, text, text, text) from public, anon;
revoke all on function public.decide_deal_room(uuid, text, text) from public, anon;
grant execute on function public.request_deal_room(uuid, text, text, text, text) to authenticated;
grant execute on function public.decide_deal_room(uuid, text, text) to authenticated;
