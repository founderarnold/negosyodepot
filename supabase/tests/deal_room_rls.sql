-- Behaviour tests for supabase/migrations/20261220000002_deal_room.sql (run after the listings, franchise and business
-- sale migrations). Made-up subjects only: sam (seller), bea (approved buyer), cy (waiting buyer), dan (another
-- member), rita (reviewer), adam (admin).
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
-- Set up: one published teaser, bea approved, cy still waiting
-- =============================================================================================================
select tests.login('sam');
set role authenticated;
with x as (
  insert into public.listings (listing_type, title, category, area_name)
  values ('business_for_sale', 'Neighbourhood bakery for sale', 'food-and-beverage', 'Iloilo City, Iloilo') returning id
) select tests.set_id('sale', id) from x;
insert into public.listing_business_for_sale (listing_id, industry, monthly_sales_band, years_operating, reason_category, included_assets)
values (tests.id('sale'), 'Bakery', '200k_500k', 6, 'retiring', array['Ovens and mixers']);
select tests.set_id('review', public.submit_listing_for_review(tests.id('sale')));
reset role;
select tests.login('adam'); set role authenticated;
select public.assign_listing_review(tests.id('review'), 'rita');
reset role;
select tests.login('rita'); set role authenticated;
select public.decide_listing_review(tests.id('review'), 'approved');
reset role;
select tests.login('bea'); set role authenticated;
select tests.set_id('room', public.request_deal_room(tests.id('sale'), 'nd-nda-2026-12-v1', 'I run two bakeries and want a third one in Iloilo.'));
reset role;
select tests.login('cy'); set role authenticated;
select tests.set_id('room_cy', public.request_deal_room(tests.id('sale'), 'nd-nda-2026-12-v1', 'Looking for a bakery to buy for my daughter.'));
reset role;
select tests.login('sam'); set role authenticated;
select tests.ok(tests.count(format('select 1 from public.deal_checklist_items where room_id = %L', tests.id('room'))) = 0,
  'a room has no checklist before approval');
select public.decide_deal_room(tests.id('room'), 'approved');

-- =============================================================================================================
-- Shared checklist: each side ticks its own box
-- =============================================================================================================
select tests.ok(tests.count(format('select 1 from public.deal_checklist_items where room_id = %L', tests.id('room'))) = 10,
  'approval adds the standard checklist of 10 items');
select tests.ok(tests.count(format($$select 1 from public.deal_checklist_items where room_id = %L and stage = 'records'$$, tests.id('room'))) = 4,
  'four of them are records');
select tests.set_id('item', (select id from public.deal_checklist_items where room_id = tests.id('room') and sort_order = 30));
select public.tick_deal_item(tests.id('item'), true);
select tests.ok((select seller_done_at from public.deal_checklist_items where id = tests.id('item')) is not null
  and (select buyer_done_at from public.deal_checklist_items where id = tests.id('item')) is null,
  'the seller''s tick fills only the seller''s box');
select tests.fails(format($$update public.deal_checklist_items set buyer_done_at = now() where id = %L$$, tests.id('item')),
  'nobody ticks the other side''s box directly');
reset role;

select tests.login('bea'); set role authenticated;
select tests.ok(tests.count('select 1 from public.deal_checklist_items') = 10, 'the approved buyer sees the checklist');
select public.tick_deal_item(tests.id('item'), true);
select tests.ok((select buyer_done_at from public.deal_checklist_items where id = tests.id('item')) is not null, 'the buyer ticks their own box');
select public.tick_deal_item(tests.id('item'), false);
select tests.ok((select buyer_done_at from public.deal_checklist_items where id = tests.id('item')) is null
  and (select seller_done_at from public.deal_checklist_items where id = tests.id('item')) is not null,
  'unticking clears only the buyer''s box');
select tests.set_id('extra', public.add_deal_item(tests.id('room'), 'visit', 'Count the stocks on the day of handover'));
select tests.ok((select added_by from public.deal_checklist_items where id = tests.id('extra')) = 'buyer', 'either side can add an item');
select tests.fails(format($$select public.add_deal_item(%L, 'visit', 'x')$$, tests.id('room')), 'an item needs a real title');
select tests.fails(format('delete from public.deal_checklist_items where id = %L', tests.id('extra')), 'checklist items are never deleted');
reset role;

select tests.login('cy'); set role authenticated;
select tests.ok(tests.count('select 1 from public.deal_checklist_items') = 0, 'a buyer still waiting sees no checklist');
select tests.fails(format('select public.tick_deal_item(%L, true)', tests.id('item')), 'a buyer still waiting cannot tick', 'approved buyer');
select tests.fails(format($$select public.add_deal_item(%L, 'visit', 'Sneaking an item in')$$, tests.id('room_cy')), 'a waiting buyer cannot add items to their own request', 'approved buyer');
reset role;

-- =============================================================================================================
-- Documents: private files, opened through the row, withdrawn but never deleted
-- =============================================================================================================
select tests.login('sam'); set role authenticated;
with x as (
  insert into public.deal_documents (room_id, title, category, mime_type, size_bytes)
  values (tests.id('room'), 'Sales 2025, by month', 'sales_records', 'application/pdf', 120000) returning id
) select tests.set_id('doc', id) from x;
select tests.ok((select object_path from public.deal_documents where id = tests.id('doc')) = tests.id('room')::text || '/' || tests.id('doc')::text || '.pdf'
  and (select shared_by from public.deal_documents where id = tests.id('doc')) = 'seller',
  'the database sets the file path and who shared it');
select tests.fails(format($$insert into public.deal_documents (room_id, title, category, mime_type, size_bytes, object_path) values (%L, 'Chosen path', 'other', 'application/pdf', 10, 'x/y.pdf')$$, tests.id('room')),
  'members cannot choose the file path');
select tests.fails(format($$insert into public.deal_documents (room_id, title, mime_type, size_bytes) values (%L, 'A program', 'application/x-msdownload', 10)$$, tests.id('room')),
  'only documents, sheets and pictures can be shared');
select tests.fails(format($$insert into public.deal_documents (room_id, title, mime_type, size_bytes) values (%L, 'Huge scan', 'application/pdf', 9000000)$$, tests.id('room')),
  'files over 4 MB are refused');
insert into storage.objects (bucket_id, name) values ('deal-documents', (select object_path from public.deal_documents where id = tests.id('doc')));
select tests.fails(format($$insert into storage.objects (bucket_id, name) values ('deal-documents', '%s/other.pdf')$$, tests.id('room')),
  'nobody uploads to a path the database did not give');
reset role;

select tests.login('bea'); set role authenticated;
select tests.ok(tests.count($$select 1 from storage.objects where bucket_id = 'deal-documents'$$) = 1, 'the approved buyer can open the file');
select tests.fails(format($$insert into storage.objects (bucket_id, name) values ('deal-documents', (select object_path from public.deal_documents where id = %L) || '.copy')$$, tests.id('doc')),
  'the buyer cannot add files next to the seller''s');
select public.note_deal_document_opened(tests.id('doc'));
select public.note_deal_document_opened(tests.id('doc'));
select tests.ok(tests.count($$select 1 from public.deal_room_events where kind = 'document_opened'$$) = 1, 'opening a file is on the timeline once an hour');
select tests.fails(format('select public.withdraw_deal_document(%L)', tests.id('doc')), 'the buyer cannot withdraw the seller''s file');
select tests.fails(format($$update public.deal_documents set title = 'Renamed' where id = %L$$, tests.id('doc')), 'documents cannot be changed');
reset role;

select tests.login('cy'); set role authenticated;
select tests.ok(tests.count($$select 1 from storage.objects where bucket_id = 'deal-documents'$$) = 0, 'a waiting buyer cannot open the file');
select tests.ok(tests.count('select 1 from public.deal_documents') = 0, 'a waiting buyer cannot see the document list');
select tests.fails(format($$insert into public.deal_documents (room_id, title, mime_type, size_bytes) values (%L, 'My proof', 'application/pdf', 10)$$, tests.id('room')),
  'a waiting buyer cannot share into someone else''s room');
reset role;
select tests.login('dan'); set role authenticated;
select tests.ok(tests.count($$select 1 from storage.objects where bucket_id = 'deal-documents'$$) = 0, 'another member cannot open the file');
select tests.fails(format('select public.note_deal_document_opened(%L)', tests.id('doc')), 'another member cannot even confirm the file exists', 'could not be found');
reset role;

select tests.login('sam'); set role authenticated;
select public.withdraw_deal_document(tests.id('doc'));
select tests.fails(format('delete from public.deal_documents where id = %L', tests.id('doc')), 'documents are never deleted');
reset role;
select tests.login('bea'); set role authenticated;
select tests.ok(tests.count($$select 1 from storage.objects where bucket_id = 'deal-documents'$$) = 0, 'a withdrawn file can no longer be opened');
select tests.ok((select withdrawn_at from public.deal_documents where id = tests.id('doc')) is not null, 'a withdrawn file stays listed as withdrawn');

-- =============================================================================================================
-- Questions and answers
-- =============================================================================================================
select tests.set_id('q', public.post_deal_message(tests.id('room'), 'How many regular customers buy every morning?'));
select tests.fails(format($$select public.post_deal_message(%L, 'Answering myself', %L)$$, tests.id('room'), tests.id('q')),
  'nobody answers their own question', 'other side');
reset role;
select tests.login('sam'); set role authenticated;
select tests.set_id('a', public.post_deal_message(tests.id('room'), 'About 120 on weekdays. The sales file shows it by month.', tests.id('q')));
select tests.ok((select kind from public.deal_messages where id = tests.id('a')) = 'answer' and (select side from public.deal_messages where id = tests.id('a')) = 'seller',
  'the seller''s answer is linked to the question');
select tests.fails(format($$update public.deal_messages set body = 'Changed' where id = %L$$, tests.id('a')), 'messages cannot be edited');
reset role;
select tests.login('cy'); set role authenticated;
select tests.ok(tests.count('select 1 from public.deal_messages') = 0, 'a waiting buyer sees no messages');
reset role;

-- =============================================================================================================
-- Offers
-- =============================================================================================================
select tests.login('bea'); set role authenticated;
select tests.set_id('o1', public.make_deal_offer(tests.id('room'), 120000000, 'Full price paid in two parts: half on signing, half on handover.'));
select tests.fails(format('select public.respond_deal_offer(%L, %L)', tests.id('o1'), 'accepted'), 'nobody accepts their own offer', 'cannot accepted');
select tests.fails(format($$select public.make_deal_offer(%L, 0, 'Nothing at all for everything')$$, tests.id('room')), 'an offer needs an amount');
select tests.fails(format($$select public.make_deal_offer(%L, 100, 'Valid in the past only', current_date - 1)$$, tests.id('room')), 'an offer cannot expire before it is made', 'today or later');
reset role;
select tests.login('sam'); set role authenticated;
select tests.set_id('o2', public.make_deal_offer(tests.id('room'), 135000000, 'Includes 2 weeks of training and the stall lease transfer.', current_date + 14));
select tests.ok((select status from public.deal_offers where id = tests.id('o1')) = 'replaced', 'a counter-offer replaces the open offer');
select tests.fails(format('select public.respond_deal_offer(%L, %L)', tests.id('o1'), 'accepted'), 'a replaced offer cannot be accepted', 'no longer open');
select tests.fails(format('select public.respond_deal_offer(%L, %L)', tests.id('o2'), 'accepted'), 'the seller cannot accept their own counter-offer');
reset role;
select tests.login('bea'); set role authenticated;
select public.respond_deal_offer(tests.id('o2'), 'accepted', 'Agreed. Our lawyers will draft the sale agreement.');
select tests.ok((select status from public.deal_offers where id = tests.id('o2')) = 'accepted', 'the buyer accepts the seller''s counter-offer');
select tests.fails(format($$select public.make_deal_offer(%L, 1000, 'Trying again after agreeing')$$, tests.id('room')), 'no new offers after one is accepted', 'already accepted');
reset role;
select tests.login('cy'); set role authenticated;
select tests.ok(tests.count('select 1 from public.deal_offers') = 0, 'a waiting buyer sees no offers');
reset role;

-- =============================================================================================================
-- Timeline and closing
-- =============================================================================================================
select tests.login('sam'); set role authenticated;
select tests.ok((select array_agg(kind order by id) from public.deal_room_events where room_id = tests.id('room'))
  = array['requested', 'approved', 'item_ticked', 'item_ticked', 'item_unticked', 'item_added', 'document_added', 'document_opened',
          'document_withdrawn', 'question', 'answer', 'offer_made', 'offer_made', 'offer_accepted'],
  'every step is on the timeline, in order');
select public.decide_deal_room(tests.id('room'), 'closed');
select tests.ok(tests.count('select 1 from public.deal_messages') = 2, 'the seller can still read a closed room');
select tests.fails(format('select public.tick_deal_item(%L, false)', tests.id('item')), 'a closed room is read-only', 'while it is open');
reset role;
select tests.login('bea'); set role authenticated;
select tests.ok(tests.count('select 1 from public.deal_checklist_items') + tests.count('select 1 from public.deal_messages') = 0,
  'the buyer is out of a closed room');
reset role;

-- =============================================================================================================
-- Structure
-- =============================================================================================================
select tests.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'deal%' and not c.relrowsecurity
), 'every deal table has row level security on');
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and table_name like 'deal%' and table_name <> 'deal_nda_terms' and grantee = 'anon'
), 'visitors have no grants on anything inside a deal room');
select tests.ok((select public from storage.buckets where id = 'deal-documents') = false, 'the documents bucket is private');

select 'All deal room RLS tests passed' as result;
rollback;
