-- Behaviour tests for supabase/migrations/20261224000001_inbox.sql (run after every earlier migration).
-- Made-up subjects only: fran (franchisor), sel (business seller), sup (supplier), pro (professional), bob (buyer and
-- client), eve (another member). Runs in one transaction and rolls back. Run with: npm run test:db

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
-- Unread count for the signed-in member in one conversation.
create function tests.unread(kind text, thread uuid) returns int language sql stable as $$
  select coalesce((select unread from public.my_inbox where thread_kind = kind and thread_id = thread), -1) $$;
grant execute on all functions in schema tests to anon, authenticated;

-- =============================================================================================================
-- Setup: four published listings, made directly (the review flow is covered by the other test files).
-- =============================================================================================================
select tests.logout();
alter table public.listings disable trigger listings_guard;
alter table public.listing_supplier_capability disable trigger listing_supplier_capability_guard;
alter table public.listing_service_package disable trigger listing_service_package_guard;
insert into public.listings (id, owner_subject, listing_type, title, category, area_level, status, published_at) values
  ('11111111-0000-4000-8000-000000000001', 'fran', 'franchise', 'Example Tea Kiosk franchise', 'food-and-beverage', 'national', 'published', now()),
  ('11111111-0000-4000-8000-000000000002', 'sel', 'business_for_sale', 'Example cafe for sale in Iloilo', 'food-and-beverage', 'national', 'published', now()),
  ('11111111-0000-4000-8000-000000000003', 'sup', 'supplier_capability', 'Example Coffee Roasters', 'coffee-and-tea', 'national', 'published', now()),
  ('11111111-0000-4000-8000-000000000004', 'pro', 'service_package', 'Example CPA: records ready for a buyer', 'services', 'national', 'published', now());
insert into public.listing_supplier_capability (listing_id, capability_kind, delivery_nationwide, sample_policy)
values ('11111111-0000-4000-8000-000000000003', 'manufacturer', true, 'free');
alter table public.listings enable trigger listings_guard;
alter table public.listing_supplier_capability enable trigger listing_supplier_capability_guard;
alter table public.listing_service_package enable trigger listing_service_package_guard;

-- =============================================================================================================
-- Franchise inquiry: the franchisor gets it unread; the buyer sees it as sent; a reply goes back
-- =============================================================================================================
select tests.login('bob');
set role authenticated;
with x as (
  insert into public.franchise_leads (listing_id, kind, message) values ('11111111-0000-4000-8000-000000000001', 'question', 'How much is the kiosk package and what is included?') returning id
) select tests.set_id('lead', id) from x;
select tests.ok(tests.unread('franchise_lead', tests.id('lead')) = 0, 'the buyer sees the inquiry they sent, already read');
select tests.ok((select side = 'buying' and last_by_me and title = 'Example Tea Kiosk franchise' and listing_id = '11111111-0000-4000-8000-000000000001'
                 from public.my_inbox where thread_id = tests.id('lead')), 'tied to its listing, on the buying side');
reset role;

select tests.login('fran');
set role authenticated;
select tests.ok(tests.unread('franchise_lead', tests.id('lead')) = 1, 'the franchisor has 1 unread');
select tests.ok((select last_event = 'inquiry' and side = 'selling' from public.my_inbox where thread_id = tests.id('lead')), 'on the selling side, as an inquiry');
select tests.fails('select message from public.inbox_items', 'no message text is kept in the inbox');
select tests.fails('select subject, actor_subject from public.inbox_items', 'members cannot read whose inbox or who did it');
select tests.fails('select alert_state from public.inbox_items', 'members cannot read alert state');
select public.mark_inbox_read('franchise_lead', tests.id('lead'));
select tests.ok(tests.unread('franchise_lead', tests.id('lead')) = 0, 'opening it marks it read');
update public.franchise_leads set reply = 'The kiosk package starts at the price in the disclosure card. Happy to call.' where id = tests.id('lead');
reset role;

select tests.login('bob');
set role authenticated;
select tests.ok(tests.unread('franchise_lead', tests.id('lead')) = 1 and (select last_event from public.my_inbox where thread_id = tests.id('lead')) = 'reply',
  'the reply is unread for the buyer');
reset role;

-- Nobody else sees any of it.
select tests.login('eve');
set role authenticated;
select tests.ok((select count(*) from public.my_inbox) = 0, 'another member sees an empty inbox');
select tests.ok((select count(*) from public.inbox_items) = 0, 'and no inbox rows');
select tests.ok((select count(*) from public.inbox_reads) = 0, 'and no read marks');
select public.mark_inbox_read('franchise_lead', tests.id('lead'));
select tests.ok((select count(*) from public.inbox_reads) = 0, 'marking someone else''s conversation does nothing');
select tests.fails($$insert into public.inbox_items (subject, thread_kind, thread_id, side, event) values ('eve', 'deal_room', gen_random_uuid(), 'buying', 'offer')$$,
  'members cannot write inbox rows');
select tests.fails($$insert into public.inbox_reads (subject, thread_kind, thread_id) values ('bob', 'franchise_lead', gen_random_uuid())$$,
  'members cannot write read marks directly');
select tests.fails($$select nd_private.inbox_note('deal_room', gen_random_uuid(), null, null, 'x', 'offer', 'bob', 'buying', 'eve', 'selling')$$,
  'members cannot call the inbox writer');
reset role;
select tests.logout();
set role anon;
select tests.fails('select 1 from public.my_inbox', 'visitors cannot read any inbox');
select tests.fails($$select public.mark_all_inbox_read()$$, 'visitors cannot mark anything');
reset role;

-- =============================================================================================================
-- Deal room: request, approval, messages and offers, each to the other side
-- =============================================================================================================
select tests.login('bob');
set role authenticated;
select tests.set_id('room', public.request_deal_room('11111111-0000-4000-8000-000000000002',
  (select version from public.deal_nda_terms where is_current), 'I run two cafes in Iloilo and want to buy a third one this year.', '1m_3m', '6_months'));
reset role;
select tests.login('sel');
set role authenticated;
select tests.ok(tests.unread('deal_room', tests.id('room')) = 1, 'the seller gets the deal room request');
select public.decide_deal_room(tests.id('room'), 'approved', 'Welcome.');
select public.mark_inbox_read('deal_room', tests.id('room'));
reset role;
select tests.login('bob');
set role authenticated;
select tests.ok((select last_event = 'deal_approved' from public.my_inbox where thread_id = tests.id('room')), 'the buyer hears it was approved');
select public.post_deal_message(tests.id('room'), 'Can you share the last 12 months of sales?');
select tests.set_id('offer', public.make_deal_offer(tests.id('room'), 150000000, 'Full price for the business, equipment and lease rights.', null));
select public.mark_inbox_read('deal_room', tests.id('room'));
reset role;
select tests.login('sel');
set role authenticated;
select tests.ok(tests.unread('deal_room', tests.id('room')) = 2, 'the seller has the question and the offer unread');
select tests.ok((select has_offer and last_event = 'offer' from public.my_inbox where thread_id = tests.id('room')), 'the conversation is marked as having an offer');
select public.respond_deal_offer(tests.id('offer'), 'declined', 'Too low.');
reset role;
select tests.login('bob');
set role authenticated;
select tests.ok(tests.unread('deal_room', tests.id('room')) = 1 and (select last_event from public.my_inbox where thread_id = tests.id('room')) = 'offer_declined',
  'the offer answer goes back to the buyer');
reset role;

-- =============================================================================================================
-- RFQ to a supplier, a buying requirement quote with a message, and a consult
-- =============================================================================================================
select tests.login('bob');
set role authenticated;
with x as (
  insert into public.supplier_requests (listing_id, kind, product, quantity, unit) values ('11111111-0000-4000-8000-000000000003', 'quote', 'Roasted coffee beans', 50, 'kg') returning id
) select tests.set_id('rfq', id) from x;
with x as (
  insert into public.buying_requirements (product, category, quantity, unit, delivery_psgc, needed_by) values ('Bulk coffee beans', 'coffee-and-tea', 200, 'kg', '0603000000', current_date + 30) returning id
) select tests.set_id('req', id) from x;
with x as (
  insert into public.service_consults (listing_id, about) values ('11111111-0000-4000-8000-000000000004', 'I want to sell my cafe next year. My records are in notebooks.') returning id
) select tests.set_id('consult', id) from x;
reset role;

select tests.login('sup');
set role authenticated;
select tests.ok((select last_event = 'rfq' and title = 'Example Coffee Roasters' from public.my_inbox where thread_id = tests.id('rfq')), 'the supplier gets the RFQ');
update public.supplier_requests set status = 'answered', reply = 'We can do 50 kg at the price below.', quoted_unit_price_centavos = 45000 where id = tests.id('rfq');
with x as (
  insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, unit, lead_time_days, delivery_terms, valid_until)
  values (tests.id('req'), '11111111-0000-4000-8000-000000000003', '[{"min_qty": 100, "unit_price_centavos": 42000}]', 100, 'kg', 7, 'Delivered to Iloilo City', current_date + 14) returning id
) select tests.set_id('quote', id) from x;
reset role;

select tests.login('bob');
set role authenticated;
select tests.ok((select last_event = 'rfq_answered' from public.my_inbox where thread_id = tests.id('rfq')), 'the buyer hears the RFQ was answered');
select tests.ok((select last_event = 'quote' and requirement_id = tests.id('req') and title = 'Bulk coffee beans' and unread = 1
                 from public.my_inbox where thread_kind = 'requirement_quote' and thread_id = tests.id('quote')), 'the quote is tied to its requirement');
insert into public.requirement_messages (quote_id, body) values (tests.id('quote'), 'Can you deliver every two weeks?');
select public.accept_requirement_quote(tests.id('quote'));
reset role;

select tests.login('sup');
set role authenticated;
select tests.ok(tests.unread('requirement_quote', tests.id('quote')) = 2 and (select last_event from public.my_inbox where thread_id = tests.id('quote')) = 'quote_accepted',
  'the supplier gets the message and the acceptance');
reset role;

select tests.login('pro');
set role authenticated;
select tests.ok(tests.unread('service_consult', tests.id('consult')) = 1, 'the professional gets the consult request');
insert into public.service_consult_messages (consult_id, body) values (tests.id('consult'), 'Happy to help. Send photos of a month of notebooks.');
select public.mark_all_inbox_read();
select tests.ok((select sum(unread) from public.my_inbox) = 0, 'mark all read clears every conversation');
reset role;

select tests.login('bob');
set role authenticated;
select tests.ok((select last_event = 'consult_message' and unread = 1 from public.my_inbox where thread_id = tests.id('consult')), 'the client gets the professional''s answer');
select tests.ok((select count(*) from public.my_inbox) = 5, 'bob has one Inbox with all five conversations');
select tests.ok((select count(*) from public.my_inbox where side = 'buying') = 5, 'all on the buying side');
reset role;

-- =============================================================================================================
-- FLAME PH alerts: only the member who did it takes them, once, and reports back
-- =============================================================================================================
select tests.login('eve');
set role authenticated;
select tests.ok((select count(*) from public.take_inbox_alerts(10)) = 0, 'another member gets no alerts to send');
reset role;

select tests.login('bob');
set role authenticated;
create temp table took as select * from public.take_inbox_alerts(10);
select tests.ok((select count(*) from took) between 1 and 10, 'bob''s server takes up to 10 alerts');
select tests.ok(not exists (select 1 from took where recipient = 'bob'), 'never an alert to yourself');
select tests.ok((select bool_and(recipient in ('fran', 'sel', 'sup', 'pro')) from took), 'each alert names the other member');
select tests.ok(not exists (select 1 from public.take_inbox_alerts(10) t join took using (id)), 'taken alerts are not handed out twice');
select public.finish_inbox_alerts(array(select id from took where event <> 'offer'), '{}', array(select id from took where event = 'offer'));
reset role;
select tests.ok((select count(*) from public.inbox_items i join took t using (id) where i.alert_state in ('sent', 'skipped')) = (select count(*) from took),
  'every taken alert is marked sent or skipped');
select tests.ok(not exists (select 1 from public.inbox_items where by_me and alert_state <> 'none'), 'your own rows never alert');

select tests.login('sel');
set role authenticated;
select public.finish_inbox_alerts(array(select id from took), '{}', '{}');
reset role;
select tests.ok((select count(*) from public.inbox_items i join took t using (id) where i.alert_state = 'sent') = (select count(*) from took where event <> 'offer'),
  'another member cannot change bob''s alerts');

-- =============================================================================================================
-- Structure
-- =============================================================================================================
select tests.ok((select relrowsecurity from pg_class where oid = 'public.inbox_items'::regclass)
            and (select relrowsecurity from pg_class where oid = 'public.inbox_reads'::regclass), 'inbox tables have row level security on');
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon' and table_name in ('inbox_items', 'inbox_reads', 'my_inbox')
), 'visitors have no grants on the inbox');
select tests.fails($$delete from public.inbox_items$$, 'inbox rows are never deleted');

select 'All inbox RLS tests passed' as result;
rollback;
