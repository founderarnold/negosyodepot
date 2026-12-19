-- Behaviour tests for supabase/migrations/20261220000001_business_sale.sql (run after the listings and franchise
-- migrations). Made-up subjects only: sam (seller), bea and cy (buyers), rita (reviewer), adam (admin).
-- Runs in one transaction and rolls back. Run with: npm run test:db

\set ON_ERROR_STOP 1
begin;

create schema tests;
grant usage on schema tests to anon, authenticated;

create function tests.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', label; end if;
  raise notice 'ok - %', label;
end $$;

create function tests.fails(stmt text, label text, expect text default null) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if expect is not null and position(expect in sqlerrm) = 0 then
      raise exception 'FAILED (wrong reason "%"): %', sqlerrm, label;
    end if;
    raise notice 'ok - % (refused: %)', label, sqlerrm;
    return;
  end;
  raise exception 'FAILED (was allowed): %', label;
end $$;

create function tests.count(q text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from (%s) q', q) into n;
  return n;
end $$;

create table tests.ids (k text primary key, v uuid);
grant select, insert, update on tests.ids to anon, authenticated;
create function tests.id(key text) returns uuid language sql stable as $$ select v from tests.ids where k = key $$;
create function tests.set_id(key text, val uuid) returns void language sql as $$
  insert into tests.ids values (key, val) on conflict (k) do update set v = excluded.v $$;
grant execute on all functions in schema tests to anon, authenticated;

create function tests.login(sub text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', sub, 'role', 'authenticated')::text, false);
$$;
create function tests.logout() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', false);
$$;

insert into public.listing_staff (subject, role) values ('rita', 'reviewer'), ('adam', 'admin')
on conflict (subject) do nothing;

-- =============================================================================================================
-- Teasers: anonymous, complete before review
-- =============================================================================================================
select tests.login('sam');
set role authenticated;

select tests.fails($$insert into public.listings (listing_type, title, category, area_name, organization_name)
  values ('business_for_sale', 'Bakery for sale in Iloilo City', 'food-and-beverage', 'Iloilo City', 'Sam''s Bakery')$$,
  'a business for sale cannot carry the business name', 'stays anonymous');
select tests.fails($$insert into public.listings (listing_type, title, category, organization_ref)
  values ('pasalo', 'Food stall pasalo in Cebu', 'food-and-beverage', 'flame-biz-1')$$,
  'a pasalo cannot link the FLAME PH business either', 'stays anonymous');

with x as (
  insert into public.listings (listing_type, title, summary, category, area_name)
  values ('business_for_sale', 'Neighbourhood bakery for sale', 'Busy bakery near a school, open daily.', 'food-and-beverage', 'Iloilo City, Iloilo')
  returning id
) select tests.set_id('sale', id) from x;
select tests.fails(format($$update public.listings set organization_name = 'Sam''s Bakery' where id = %L$$, tests.id('sale')),
  'the business name cannot be added later', 'stays anonymous');

insert into public.listing_business_for_sale (listing_id, industry) values (tests.id('sale'), 'Bakery');
select tests.fails(format('select public.submit_listing_for_review(%L)', tests.id('sale')),
  'an incomplete teaser cannot go to review', 'Finish the teaser first');
select tests.ok(cardinality(nd_private.sale_teaser_missing(tests.id('sale'))) = 4, 'four teaser items are missing');
select tests.fails(format($$update public.listing_business_for_sale set reason_category = 'bored' where listing_id = %L$$, tests.id('sale')),
  'only the listed reason categories are allowed');
update public.listing_business_for_sale set monthly_sales_band = '200k_500k', years_operating = 6, reason_category = 'retiring',
  included_assets = array['Ovens and mixers', 'Stall lease (8 months left)', 'Recipes and training']
where listing_id = tests.id('sale');
select tests.ok(cardinality(nd_private.sale_teaser_missing(tests.id('sale'))) = 0, 'the teaser is complete');
select tests.set_id('review', public.submit_listing_for_review(tests.id('sale')));

-- A draft that is never published, for the "only published listings take requests" check.
with x as (
  insert into public.listings (listing_type, title, category, area_name) values ('business_for_sale', 'Draft laundry for sale', 'laundry', 'Cebu') returning id
) select tests.set_id('draft', id) from x;

-- Franchise listings still keep their business link.
with x as (
  insert into public.listings (listing_type, title, category, organization_name) values ('franchise', 'Example franchise still named', 'retail', 'Example Co') returning id
) select tests.set_id('fr', id) from x;
select tests.ok((select organization_name from public.listings where id = tests.id('fr')) = 'Example Co', 'franchise listings keep their business name');
reset role;

select tests.login('adam');
set role authenticated;
select public.assign_listing_review(tests.id('review'), 'rita');
reset role;
select tests.login('rita');
set role authenticated;
select public.decide_listing_review(tests.id('review'), 'approved');
reset role;
select tests.ok((select status from public.listings where id = tests.id('sale')) = 'published', 'the reviewed teaser is published');

select tests.logout();
set role anon;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L and organization_name is null', tests.id('sale'))) = 1,
  'a visitor sees the teaser without a business name');
select tests.ok((select reason_category from public.listing_business_for_sale where listing_id = tests.id('sale')) = 'retiring',
  'a visitor sees the teaser details');
select tests.ok(tests.count('select 1 from public.deal_nda_terms where is_current') = 1, 'a visitor can read the current NDA');
select tests.fails(format($$select public.request_deal_room(%L, 'nd-nda-2026-12-v1', 'I run two bakeries and want a third one in Iloilo.')$$, tests.id('sale')),
  'a visitor who is not signed in cannot ask for the deal room');
select tests.fails('select 1 from public.deal_rooms', 'a visitor cannot read deal rooms');
reset role;

-- =============================================================================================================
-- Requests: signed in, NDA accepted, one open request per buyer
-- =============================================================================================================
select tests.login('bea');
set role authenticated;
select tests.fails(format($$select public.request_deal_room(%L, 'nd-nda-2020-01-v9', 'I run two bakeries and want a third one in Iloilo.')$$, tests.id('sale')),
  'a request needs the current NDA', 'accept the current NDA');
select tests.fails(format($$select public.request_deal_room(%L, 'nd-nda-2026-12-v1', 'Too short')$$, tests.id('sale')),
  'a request needs a short introduction');
select tests.fails(format($$select public.request_deal_room(%L, 'nd-nda-2026-12-v1', 'I run two bakeries and want a third one in Iloilo.')$$, tests.id('draft')),
  'nobody can ask about a draft', 'not open');
select tests.set_id('room_bea', public.request_deal_room(tests.id('sale'), 'nd-nda-2026-12-v1',
  'I run two bakeries and want a third one in Iloilo.', '1m_3m', '3_months'));
select tests.fails(format($$select public.request_deal_room(%L, 'nd-nda-2026-12-v1', 'Asking a second time for the same room.')$$, tests.id('sale')),
  'a buyer cannot open a second request on the same business');
select tests.ok((select status from public.my_deal_rooms where id = tests.id('room_bea')) = 'requested'
  and (select side from public.my_deal_rooms where id = tests.id('room_bea')) = 'buyer'
  and (select listing ->> 'title' from public.my_deal_rooms where id = tests.id('room_bea')) = 'Neighbourhood bakery for sale',
  'the buyer sees their request, their side and the listing');
select tests.ok((select nda_version from public.deal_rooms where id = tests.id('room_bea')) = 'nd-nda-2026-12-v1'
  and (select nda_accepted_at from public.deal_rooms where id = tests.id('room_bea')) is not null,
  'the NDA version and the time it was accepted are recorded');
select tests.fails('select buyer_subject, owner_subject from public.deal_rooms', 'members cannot read the subjects behind a room');
select tests.ok(tests.count('select 1 from public.deal_room_events') = 0, 'a buyer waiting for approval sees nothing inside the room');
select tests.fails(format($$select public.decide_deal_room(%L, 'approved')$$, tests.id('room_bea')),
  'a buyer cannot approve their own request');
select tests.fails(format($$update public.deal_rooms set status = 'approved' where id = %L$$, tests.id('room_bea')),
  'nobody changes a room directly');
reset role;

select tests.login('cy');
set role authenticated;
select tests.set_id('room_cy', public.request_deal_room(tests.id('sale'), 'nd-nda-2026-12-v1', 'Looking for a bakery to buy for my daughter.'));
select tests.ok(tests.count('select 1 from public.my_deal_rooms') = 1, 'another buyer sees only their own request');
select tests.ok(tests.count(format('select 1 from public.deal_rooms where id = %L', tests.id('room_bea'))) = 0, 'another buyer cannot open bea''s room by id');
reset role;

select tests.login('sam');
set role authenticated;
select tests.fails(format($$select public.request_deal_room(%L, 'nd-nda-2026-12-v1', 'Asking for my own deal room to test.')$$, tests.id('sale')),
  'a seller cannot ask for their own deal room', 'own listing');

-- =============================================================================================================
-- The seller approves or declines each buyer
-- =============================================================================================================
select tests.ok(tests.count('select 1 from public.my_deal_rooms where side = ''seller''') = 2, 'the seller sees both requests');
select tests.ok((select intro from public.my_deal_rooms where id = tests.id('room_bea')) like 'I run two bakeries%'
  and (select budget_band from public.my_deal_rooms where id = tests.id('room_bea')) = '1m_3m',
  'the seller reads the buyer''s introduction and budget');
select public.decide_deal_room(tests.id('room_bea'), 'approved', 'Welcome. The records are inside.');
select public.decide_deal_room(tests.id('room_cy'), 'declined', 'Thank you. I am talking with another buyer for now.');
select tests.fails(format($$select public.decide_deal_room(%L, 'approved')$$, tests.id('room_cy')),
  'a declined request cannot be approved later', 'cannot go from declined');
select tests.fails(format($$select public.decide_deal_room(%L, 'withdrawn')$$, tests.id('room_bea')),
  'the seller cannot withdraw for the buyer');
select tests.fails(format('delete from public.deal_rooms where id = %L', tests.id('room_bea')), 'rooms are never deleted');
select tests.ok(tests.count(format('select 1 from public.deal_room_events where room_id = %L', tests.id('room_bea'))) = 2,
  'the seller sees the room''s timeline (requested, approved)');
reset role;

select tests.login('bea');
set role authenticated;
select tests.ok((select status from public.my_deal_rooms where id = tests.id('room_bea')) = 'approved', 'the buyer sees the approval');
select tests.ok(tests.count('select 1 from public.deal_room_events') = 2, 'an approved buyer sees the timeline');
select tests.ok(nd_private.deal_side(tests.id('room_bea')) = 'buyer', 'an approved buyer is inside the room');
select tests.fails(format($$select nd_private.log_deal_event(%L, 'offer_accepted', 'seller')$$, tests.id('room_bea')),
  'members cannot write the timeline themselves', 'permission denied');
reset role;

select tests.login('cy');
set role authenticated;
select tests.ok((select decision_note from public.my_deal_rooms where id = tests.id('room_cy')) like 'Thank you.%', 'a declined buyer sees the seller''s note');
select tests.ok(nd_private.deal_side(tests.id('room_cy')) is null, 'a declined buyer is not inside the room');
select tests.ok(tests.count('select 1 from public.deal_room_events') = 0, 'a declined buyer sees no timeline');
reset role;

select tests.login('bea');
set role authenticated;
select public.decide_deal_room(tests.id('room_bea'), 'withdrawn');
select tests.ok(nd_private.deal_side(tests.id('room_bea')) is null, 'a buyer who withdrew is out of the room');
reset role;
select tests.login('sam');
set role authenticated;
select tests.fails(format($$select public.decide_deal_room(%L, 'closed')$$, tests.id('room_bea')), 'a withdrawn room cannot be closed again');
reset role;

-- =============================================================================================================
-- Structure
-- =============================================================================================================
select tests.fails($$update public.deal_nda_terms set body = body || ' changed' where version = 'nd-nda-2026-12-v1'$$,
  'an NDA version cannot be rewritten', 'cannot be rewritten');
select tests.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'deal%' and not c.relrowsecurity
), 'every deal table has row level security on');
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and table_name in ('deal_rooms', 'deal_room_events', 'my_deal_rooms') and grantee = 'anon'
), 'visitors have no grants on deal rooms');
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and table_name like 'deal%' and grantee = 'authenticated' and privilege_type in ('INSERT', 'UPDATE', 'DELETE')
), 'members change deal rooms only through the functions');

select 'All business sale RLS tests passed' as result;
rollback;
