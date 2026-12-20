-- Behaviour tests for supabase/migrations/20261225000001_points.sql (run after every earlier migration).
-- Made-up subjects only: sel (business seller), sup (supplier), pro (professional), bob (buyer and client), eve
-- (another member). Runs in one transaction and rolls back. Run with: npm run test:db

\set ON_ERROR_STOP 1
begin;

create schema tests;
grant usage on schema tests to anon, authenticated;

create function tests.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', label; end if;
  raise notice 'ok - %', label;
end $$;

create function tests.fails(stmt text, label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    raise notice 'ok - % (refused: %)', label, sqlerrm;
    return;
  end;
  raise exception 'FAILED (was allowed): %', label;
end $$;

create table tests.ids (k text primary key, v uuid);
grant select, insert, update on tests.ids to anon, authenticated;
create function tests.id(key text) returns uuid language sql stable as $$ select v from tests.ids where k = key $$;
create function tests.set_id(key text, val uuid) returns void language sql as $$
  insert into tests.ids values (key, val) on conflict (k) do update set v = excluded.v $$;
create function tests.login(sub text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', sub, 'role', 'authenticated')::text, false);
$$;
create function tests.logout() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', false);
$$;
-- What is waiting for a member (read as the database owner; members cannot read the outbox).
create function tests.keys(who text, st text default null) returns text language sql stable as $$
  select coalesce(string_agg(idem_key, ',' order by idem_key), '') from public.point_outbox where subject = who and (st is null or state = st) $$;
-- FLAME PH's answer for every row now being sent for a member.
create function tests.answer(who text, res text, pts int) returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'result', res, 'points', pts)), '[]') from public.point_outbox where subject = who and state = 'sending' $$;
grant execute on all functions in schema tests to anon, authenticated;

-- =============================================================================================================
-- Setup: three published listings and a listing in review (made directly; the flows have their own tests).
-- =============================================================================================================
select tests.logout();
alter table public.listings disable trigger listings_guard;
alter table public.listing_supplier_capability disable trigger listing_supplier_capability_guard;
alter table public.listing_reviews disable trigger listing_reviews_guard;
alter table public.listing_reviews disable trigger listing_reviews_supplier_profile;
insert into public.listings (id, owner_subject, listing_type, title, category, area_level, status, published_at) values
  ('22222222-0000-4000-8000-000000000002', 'sel', 'business_for_sale', 'Example cafe for sale in Iloilo', 'food-and-beverage', 'national', 'published', now()),
  ('22222222-0000-4000-8000-000000000003', 'sup', 'supplier_capability', 'Example Coffee Roasters', 'coffee-and-tea', 'national', 'published', now()),
  ('22222222-0000-4000-8000-000000000004', 'pro', 'service_package', 'Example CPA: records ready for a buyer', 'services', 'national', 'published', now()),
  ('22222222-0000-4000-8000-000000000005', 'sup', 'supplier_capability', 'Example Coffee Roasters, second line', 'coffee-and-tea', 'national', 'in_review', null),
  ('22222222-0000-4000-8000-000000000006', 'sup', 'supplier_capability', 'Example Coffee Roasters, third line', 'coffee-and-tea', 'national', 'in_review', null);
insert into public.listing_supplier_capability (listing_id, capability_kind, delivery_nationwide, sample_policy)
values ('22222222-0000-4000-8000-000000000003', 'manufacturer', true, 'free');
insert into public.listing_reviews (id, listing_id, revision, status, submitted_by) values
  ('33333333-0000-4000-8000-000000000005', '22222222-0000-4000-8000-000000000005', 1, 'pending', 'sup'),
  ('33333333-0000-4000-8000-000000000006', '22222222-0000-4000-8000-000000000006', 1, 'pending', 'sup');

-- =============================================================================================================
-- First listing approved: noted once for the owner
-- =============================================================================================================
update public.listing_reviews set status = 'approved', decided_by = 'rita', decided_at = now() where id = '33333333-0000-4000-8000-000000000005';
update public.listing_reviews set status = 'approved', decided_by = 'rita', decided_at = now() where id = '33333333-0000-4000-8000-000000000006';
alter table public.listings enable trigger listings_guard;
alter table public.listing_supplier_capability enable trigger listing_supplier_capability_guard;
alter table public.listing_reviews enable trigger listing_reviews_guard;
alter table public.listing_reviews enable trigger listing_reviews_supplier_profile;
select tests.ok(tests.keys('sup') = 'nd:pt:first_listing:22222222-0000-4000-8000-000000000005', 'first approved listing noted once, not the second');

-- =============================================================================================================
-- Members cannot read, write or send anyone's points
-- =============================================================================================================
select tests.login('sup');
set role authenticated;
select tests.fails('select * from public.point_outbox', 'members cannot read the outbox');
select tests.fails($$insert into public.point_outbox (subject, event_type, source_id, idem_key) values ('sup', 'deal_confirmed', 'do:22222222-0000-4000-8000-000000000002', 'nd:pt:deal:fake')$$,
  'members cannot add events');
select tests.fails($$select nd_private.point_note('sup', 'deal_confirmed', 'do:22222222-0000-4000-8000-000000000002', 'nd:pt:deal:fake')$$, 'members cannot call the writer');
select tests.fails($$select nd_private.point_void('nd:pt:first_listing:22222222-0000-4000-8000-000000000005')$$, 'members cannot void');
reset role;
select tests.login('eve');
set role authenticated;
select tests.ok((select count(*) from public.take_point_events(10)) = 0, 'another member takes nothing of sup''s');
reset role;
select tests.logout();
set role anon;
select tests.fails('select * from public.take_point_events(10)', 'visitors cannot take events');
select tests.fails('select * from public.take_point_toasts()', 'visitors cannot take toasts');
reset role;

-- =============================================================================================================
-- Sending: take, report back, retry on failure, and the "+30 points" message given once
-- =============================================================================================================
select tests.login('sup');
set role authenticated;
select tests.ok((select count(*) = 1 and bool_and(event_type = 'first_listing_approved' and action = 'earn') from public.take_point_events(10)), 'the owner''s server takes the event');
select tests.ok((select count(*) from public.take_point_events(10)) = 0, 'taken rows are not taken twice at once');
select public.finish_point_events(tests.answer('sup', 'added', 30));
select tests.ok((select count(*) = 1 and sum(points) = 30 from public.take_point_toasts()), 'the +30 message is given');
select tests.ok((select count(*) from public.take_point_toasts()) = 0, 'and only once');
reset role;
select tests.ok(tests.keys('sup', 'sent') = 'nd:pt:first_listing:22222222-0000-4000-8000-000000000005', 'marked sent');

-- =============================================================================================================
-- RFQ answered fast, buying requirement quote fast, accepted (both sides), then withdrawn and undone
-- =============================================================================================================
select tests.login('bob');
set role authenticated;
with x as (
  insert into public.supplier_requests (listing_id, kind, product, quantity, unit) values ('22222222-0000-4000-8000-000000000003', 'quote', 'Roasted coffee beans', 50, 'kg') returning id
) select tests.set_id('rfq', id) from x;
with x as (
  insert into public.buying_requirements (product, category, quantity, unit, delivery_psgc, needed_by) values ('Bulk coffee beans', 'coffee-and-tea', 200, 'kg', '0603000000', current_date + 30) returning id
) select tests.set_id('req', id) from x;
reset role;

select tests.login('sup');
set role authenticated;
update public.supplier_requests set status = 'answered', reply = 'We can do 50 kg at the price below.', quoted_unit_price_centavos = 45000 where id = tests.id('rfq');
with x as (
  insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, unit, lead_time_days, delivery_terms, valid_until)
  values (tests.id('req'), '22222222-0000-4000-8000-000000000003', '[{"min_qty": 100, "unit_price_centavos": 42000}]', 100, 'kg', 7, 'Delivered to Iloilo City', current_date + 14) returning id
) select tests.set_id('quote', id) from x;
reset role;
select tests.ok(position('nd:pt:fast:sr:' || tests.id('rfq') in tests.keys('sup', 'pending')) > 0, 'RFQ answered within 48 hours noted');
select tests.ok(position('nd:pt:fast:rq:' || tests.id('quote') in tests.keys('sup', 'pending')) > 0, 'quote within 48 hours noted');

-- An RFQ answered after 48 hours earns nothing.
select tests.login('bob');
set role authenticated;
with x as (
  insert into public.supplier_requests (listing_id, kind, product) values ('22222222-0000-4000-8000-000000000003', 'sample', 'Sample pack of beans') returning id
) select tests.set_id('slow', id) from x;
reset role;
alter table public.supplier_requests disable trigger supplier_requests_guard;
update public.supplier_requests set created_at = now() - interval '3 days' where id = tests.id('slow');
alter table public.supplier_requests enable trigger supplier_requests_guard;
select tests.login('sup');
set role authenticated;
update public.supplier_requests set status = 'answered', reply = 'Sorry for the wait, samples ship Monday.' where id = tests.id('slow');
reset role;
select tests.ok(position(tests.id('slow')::text in tests.keys('sup')) = 0, 'a slow answer earns nothing');

select tests.login('bob');
set role authenticated;
select public.accept_requirement_quote(tests.id('quote'));
reset role;
select tests.ok(position('nd:pt:deal:rqa:' || tests.id('quote') || ':seller' in tests.keys('sup')) > 0, 'accepted quote: the supplier''s deal is noted');
select tests.ok(tests.keys('bob') = 'nd:pt:deal:rqa:' || tests.id('quote') || ':buyer', 'and the buyer''s');

-- The buyer's event goes out (sent), then the acceptance is undone: a void follows. The supplier's never went out:
-- it is skipped, nothing is sent.
select tests.login('bob');
set role authenticated;
select public.finish_point_events((select jsonb_agg(jsonb_build_object('id', id, 'result', 'added', 'points', 20)) from public.take_point_events(10)));
reset role;
-- (Undone directly, as staff fixing a mistake would.)
alter table public.requirement_quotes disable trigger requirement_quotes_guard;
update public.requirement_quotes set status = 'submitted' where id = tests.id('quote');
alter table public.requirement_quotes enable trigger requirement_quotes_guard;
select tests.ok((select state = 'skipped' from public.point_outbox where idem_key = 'nd:pt:deal:rqa:' || tests.id('quote') || ':seller'), 'unsent event skipped');
select tests.ok((select action = 'void' and voids = 'nd:pt:deal:rqa:' || tests.id('quote') || ':buyer' and state = 'pending'
                 from public.point_outbox where idem_key = 'nd:pt:deal:rqa:' || tests.id('quote') || ':buyer:void'), 'sent event gets a void');
select tests.login('bob');
set role authenticated;
select tests.ok((select count(*) = 1 and bool_and(action = 'void') from public.take_point_events(10)), 'the void goes to FLAME PH');
reset role;

-- A failed send is tried again.
select tests.login('sup');
set role authenticated;
select public.finish_point_events((select jsonb_agg(jsonb_build_object('id', id, 'result', 'failed')) from public.take_point_events(10)));
select tests.ok((select count(*) from public.take_point_events(10)) >= 2, 'failed events are taken again');
reset role;

-- =============================================================================================================
-- Deal room offer accepted, consult agreed: both sides
-- =============================================================================================================
select tests.login('bob');
set role authenticated;
select tests.set_id('room', public.request_deal_room('22222222-0000-4000-8000-000000000002',
  (select version from public.deal_nda_terms where is_current), 'I run two cafes in Iloilo and want to buy a third one this year.', '1m_3m', '6_months'));
reset role;
select tests.login('sel');
set role authenticated;
select public.decide_deal_room(tests.id('room'), 'approved', 'Welcome.');
reset role;
select tests.login('bob');
set role authenticated;
select tests.set_id('offer', public.make_deal_offer(tests.id('room'), 150000000, 'Full price for the business, equipment and lease rights.', null));
with x as (
  insert into public.service_consults (listing_id, about) values ('22222222-0000-4000-8000-000000000004', 'I want to sell my cafe next year. My records are in notebooks.') returning id
) select tests.set_id('consult', id) from x;
reset role;
select tests.login('sel');
set role authenticated;
select public.respond_deal_offer(tests.id('offer'), 'accepted', 'Deal.');
reset role;
select tests.ok(tests.keys('sel') = 'nd:pt:deal:do:' || tests.id('offer') || ':seller', 'accepted offer: seller noted');
select tests.ok(position('nd:pt:deal:do:' || tests.id('offer') || ':buyer' in tests.keys('bob')) > 0, 'and buyer');
select tests.login('pro');
set role authenticated;
update public.service_consults set status = 'agreed' where id = tests.id('consult');
reset role;
select tests.ok(tests.keys('pro') = 'nd:pt:deal:sc:' || tests.id('consult') || ':seller', 'agreed consult: professional noted');
select tests.ok(position('nd:pt:deal:sc:' || tests.id('consult') || ':buyer' in tests.keys('bob')) > 0, 'and client');
select tests.fails($$delete from public.point_outbox$$, 'outbox rows are never deleted');

rollback;
\echo 'All points RLS tests passed'
