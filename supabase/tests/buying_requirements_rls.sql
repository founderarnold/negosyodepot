-- Behaviour tests for supabase/migrations/20261222000001_buying_requirements.sql (run after the supplier profile migration).
-- Made-up subjects only: sam, pia, nina, tess (suppliers), bob (buyer), carol (another member), rita (reviewer), adam (admin).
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

insert into public.listing_staff (subject, role) values ('rita', 'reviewer'), ('adam', 'admin');

-- Three published supplier profiles: sam (food, Western Visayas), pia (food, Metro Manila only, free samples),
-- nina (retail packaging, nationwide). One more draft profile for sam.
create function tests.supplier(who text, key text, title text, category text, nationwide boolean, areas text[], samples text) returns void
language plpgsql as $$
declare lid uuid; rid uuid;
begin
  perform tests.login(who);
  set local role authenticated;
  insert into public.listings (listing_type, title, category, organization_name) values ('supplier_capability', title, category, title) returning id into lid;
  insert into public.listing_supplier_capability (listing_id, capability_kind, product_lines, min_order_qty, min_order_unit, moq_price_tiers, capacity_band, lead_time_days, delivery_nationwide, delivery_psgc, sample_policy)
  values (lid, 'manufacturer', '{"Something"}', 100, 'packs', '[{"min_qty":100,"unit_price_centavos":4500}]', '1k_10k', 7, nationwide, areas, samples);
  rid := public.submit_listing_for_review(lid);
  reset role;
  perform tests.login('adam');
  set local role authenticated;
  perform public.assign_listing_review(rid, 'rita');
  reset role;
  perform tests.login('rita');
  set local role authenticated;
  perform public.decide_listing_review(rid, 'approved');
  reset role;
  perform tests.set_id(key, lid);
end $$;

select tests.supplier('sam', 'sam', 'Example Foods Iloilo', 'food-and-beverage', false, '{"0600000000"}', 'paid');
select tests.supplier('pia', 'pia', 'Example Snacks Manila', 'food-and-beverage', false, '{"1300000000"}', 'free');
select tests.supplier('nina', 'nina', 'Example Packaging', 'retail', true, '{}', 'none');
reset role;
select tests.ok((select count(*) from public.listings where status = 'published') = 3, 'three supplier profiles are published');

-- =============================================================================================================
-- Posting a requirement
-- =============================================================================================================
select tests.logout();
set role anon;
select tests.fails($$insert into public.buying_requirements (product, category, quantity, delivery_psgc, needed_by) values ('Dried mango', 'food-and-beverage', 500, '0603000000', current_date + 30)$$,
  'a visitor who is not signed in cannot post a requirement');
select tests.fails('select 1 from public.buying_requirements', 'a visitor cannot read requirements');
reset role;

select tests.login('bob');
set role authenticated;
with x as (
  insert into public.buying_requirements (product, category, specs, quantity, unit, target_unit_price_centavos, delivery_psgc, delivery_area, needed_by, sample_needed)
  values ('Dried mango', 'food-and-beverage', '100 g resealable pouch, own label', 500, 'packs', 4200, '0603000000', 'Iloilo', current_date + 30, true)
  returning id
) select tests.set_id('req', id) from x;
select tests.ok((select status from public.buying_requirements where id = tests.id('req')) = 'open', 'a new requirement starts open');
select tests.fails($$insert into public.buying_requirements (product, category, quantity, delivery_psgc, needed_by) values ('Late', 'food-and-beverage', 5, '0603000000', current_date - 1)$$,
  'the needed-by date cannot be in the past', 'already passed');
select tests.fails($$insert into public.buying_requirements (product, category, quantity, delivery_psgc, needed_by, visibility) values ('Boxes', 'retail', 5, '0603000000', current_date + 5, 'invited')$$,
  'invited-only needs at least one supplier');
select tests.fails(format($$insert into public.buying_requirements (product, category, quantity, delivery_psgc, needed_by, visibility, invited_listing_ids) values ('Boxes', 'retail', 5, '0603000000', current_date + 5, 'invited', array[%L::uuid])$$, gen_random_uuid()),
  'only published suppliers can be invited', 'published suppliers');
select tests.fails($$insert into public.buying_requirements (product, category, quantity, delivery_psgc, needed_by, buyer_subject) values ('Pretend', 'retail', 5, '0603000000', current_date + 5, 'carol')$$,
  'a buyer cannot post as someone else');
select tests.fails($$insert into public.buying_requirements (product, category, quantity, delivery_psgc, needed_by) values ('Zero', 'retail', 0, '0603000000', current_date + 5)$$,
  'a requirement needs a quantity above zero');
-- Invited-only, to nina (packaging) even though she is in another category.
with x as (
  insert into public.buying_requirements (product, category, quantity, unit, delivery_psgc, needed_by, visibility, invited_listing_ids)
  values ('Kraft boxes', 'food-and-beverage', 2000, 'pcs', '0603000000', current_date + 20, 'invited', array[tests.id('nina'), tests.id('nina')])
  returning id
) select tests.set_id('inv', id) from x;
select tests.ok((select cardinality(invited_listing_ids) from public.buying_requirements where id = tests.id('inv')) = 1, 'invited suppliers are kept once');
select tests.fails('select buyer_subject from public.buying_requirements', 'nobody reads the buyer''s member code');
select tests.fails(format($$update public.buying_requirements set quantity = 1 where id = %L$$, tests.id('req')), 'a buyer cannot edit a posted requirement');
select tests.fails(format('delete from public.buying_requirements where id = %L', tests.id('req')), 'requirements are never deleted');
select tests.ok(tests.count('select 1 from public.my_buying_requirements') = 2, 'the buyer sees both of their requirements');
reset role;

-- =============================================================================================================
-- Matching: category and area, or invited
-- =============================================================================================================
select tests.login('sam');
set role authenticated;
select tests.ok(tests.count(format('select 1 from public.requirements_for_me where id = %L', tests.id('req'))) = 1,
  'a food supplier delivering to the buyer''s region sees the requirement');
select tests.ok((select listing_id from public.requirements_for_me where id = tests.id('req')) = tests.id('sam'), 'it says which profile matched');
select tests.ok(tests.count(format('select 1 from public.requirements_for_me where id = %L', tests.id('inv'))) = 0,
  'a supplier who was not invited does not see an invited-only requirement');
reset role;

select tests.login('pia');
set role authenticated;
select tests.ok(tests.count('select 1 from public.requirements_for_me') = 0, 'a supplier who does not deliver to the area sees nothing');
select tests.ok(tests.count('select 1 from public.buying_requirements') = 0, 'and cannot read the requirement directly');
select tests.fails(format($$insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, lead_time_days, delivery_terms, valid_until) values (%L, %L, '[{"min_qty":100,"unit_price_centavos":4000}]', 100, 5, 'Delivered', current_date + 10)$$, tests.id('req'), tests.id('pia')),
  'a supplier outside the area cannot quote');
reset role;

select tests.login('nina');
set role authenticated;
select tests.ok(tests.count('select 1 from public.requirements_for_me') = 1, 'the invited supplier sees only the requirement they were invited to');
select tests.ok((select invited from public.requirements_for_me) , 'it is marked as an invitation');
reset role;

select tests.login('carol');
set role authenticated;
select tests.ok(tests.count('select 1 from public.buying_requirements') + tests.count('select 1 from public.requirements_for_me') = 0,
  'a member with no supplier profile sees no one else''s requirements');
reset role;

-- =============================================================================================================
-- Quotes
-- =============================================================================================================
select tests.login('sam');
set role authenticated;
select tests.fails(format($$insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, lead_time_days, delivery_terms, valid_until) values (%L, %L, '[{"min_qty":500,"unit_price_centavos":4000},{"min_qty":100,"unit_price_centavos":4500}]', 100, 7, 'Delivered to Iloilo', current_date + 14)$$, tests.id('req'), tests.id('sam')),
  'quote tiers must go up in quantity');
select tests.fails(format($$insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, lead_time_days, delivery_terms, valid_until) values (%L, %L, '[]', 100, 7, 'Delivered to Iloilo', current_date + 14)$$, tests.id('req'), tests.id('sam')),
  'a quote needs at least one price tier');
select tests.fails(format($$insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, lead_time_days, delivery_terms, valid_until) values (%L, %L, '[{"min_qty":100,"unit_price_centavos":4500}]', 100, 7, 'Delivered to Iloilo', current_date - 1)$$, tests.id('req'), tests.id('sam')),
  'a quote cannot already be expired', 'today or later');
select tests.fails(format($$insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, lead_time_days, delivery_terms, valid_until) values (%L, %L, '[{"min_qty":100,"unit_price_centavos":4500}]', 100, 7, 'Delivered', current_date + 14)$$, tests.id('req'), tests.id('pia')),
  'a supplier cannot quote from someone else''s profile');
with x as (
  insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, unit, lead_time_days, delivery_terms, valid_until, note)
  values (tests.id('req'), tests.id('sam'), '[{"min_qty":100,"unit":"packs","unit_price_centavos":4500},{"min_qty":500,"unit":"packs","unit_price_centavos":4100}]', 100, 'packs', 7, 'Delivered to Iloilo City, buyer pays the courier', current_date + 14, 'Own label adds ₱2 a pack.')
  returning id
) select tests.set_id('q_sam', id) from x;
select tests.ok((select supplier_name from public.requirement_quotes where id = tests.id('q_sam')) = 'Example Foods Iloilo', 'the quote carries the supplier''s name');
select tests.fails(format($$insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, lead_time_days, delivery_terms, valid_until) values (%L, %L, '[{"min_qty":100,"unit_price_centavos":4400}]', 100, 7, 'Delivered', current_date + 14)$$, tests.id('req'), tests.id('sam')),
  'one quote per supplier profile per requirement (revise it instead)');
update public.requirement_quotes set tiers = '[{"min_qty":100,"unit":"packs","unit_price_centavos":4400},{"min_qty":500,"unit":"packs","unit_price_centavos":4000}]' where id = tests.id('q_sam');
select tests.ok((select (tiers -> 0 ->> 'unit_price_centavos')::int from public.requirement_quotes where id = tests.id('q_sam')) = 4400, 'the supplier can revise an open quote');
select tests.fails(format($$update public.requirement_quotes set status = 'accepted' where id = %L$$, tests.id('q_sam')), 'a supplier cannot accept their own quote', 'Only the buyer');
select tests.ok((select my_quote_status from public.requirements_for_me where id = tests.id('req')) = 'submitted', 'the supplier sees their quote on the requirement');
select tests.fails('select owner_subject from public.requirement_quotes', 'nobody reads member codes on a quote');
reset role;

select tests.login('nina');
set role authenticated;
with x as (
  insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, unit, lead_time_days, delivery_terms, valid_until)
  values (tests.id('inv'), tests.id('nina'), '[{"min_qty":1000,"unit":"pcs","unit_price_centavos":800}]', 1000, 'pcs', 10, 'Delivered nationwide by courier', current_date + 7)
  returning id
) select tests.set_id('q_nina', id) from x;
select tests.ok(tests.count('select 1 from public.requirement_quote_board') = 1, 'a supplier sees only their own quotes');
reset role;

select tests.login('bob');
set role authenticated;
select tests.ok(tests.count(format('select 1 from public.requirement_quote_board where requirement_id = %L', tests.id('req'))) = 1, 'the buyer sees the quote on their requirement');
select tests.ok((select side from public.requirement_quote_board where id = tests.id('q_sam')) = 'buyer', 'the board says the buyer''s side');
select tests.ok((select sample_policy from public.requirement_quote_board where id = tests.id('q_sam')) = 'paid', 'the board shows the supplier''s sample policy');
select tests.ok((select quote_count from public.my_buying_requirements where id = tests.id('req')) = 1, 'the requirement counts its quotes');
update public.requirement_quotes set status = 'accepted' where id = tests.id('q_sam');
reset role;
select tests.ok((select status from public.requirement_quotes where id = tests.id('q_sam')) = 'submitted', 'a buyer cannot change a quote directly');

-- =============================================================================================================
-- Questions and answers
-- =============================================================================================================
select tests.login('bob');
set role authenticated;
insert into public.requirement_messages (quote_id, body) values (tests.id('q_sam'), 'Can you print our logo on the pouch?');
select tests.ok((select author_side from public.requirement_messages where quote_id = tests.id('q_sam')) = 'buyer', 'the buyer''s question is marked as the buyer''s');
reset role;
select tests.login('sam');
set role authenticated;
insert into public.requirement_messages (quote_id, body) values (tests.id('q_sam'), 'Yes, ₱2 more a pack.');
select tests.ok(tests.count(format('select 1 from public.requirement_messages where quote_id = %L', tests.id('q_sam'))) = 2, 'the supplier reads the question and answers');
select tests.fails(format($$insert into public.requirement_messages (quote_id, body) values (%L, 'Peeking')$$, tests.id('q_nina')), 'a supplier cannot write under another supplier''s quote');
select tests.fails('update public.requirement_messages set body = ''changed''', 'messages cannot be changed');
reset role;
select tests.login('carol');
set role authenticated;
select tests.ok(tests.count('select 1 from public.requirement_messages') = 0, 'another member reads no messages');
select tests.fails(format($$insert into public.requirement_messages (quote_id, body) values (%L, 'Hello')$$, tests.id('q_sam')), 'another member cannot write');
reset role;

-- =============================================================================================================
-- Accept one quote; close; reorder
-- =============================================================================================================
-- A second supplier in the area joins: a new food supplier for all of Western Visayas' Iloilo province.
select tests.supplier('tess', 'tess', 'Example Fruit Co', 'food-and-beverage', false, '{"0603000000"}', 'none');
reset role;
select tests.login('tess');
set role authenticated;
with x as (
  insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, lead_time_days, delivery_terms, valid_until)
  values (tests.id('req'), tests.id('tess'), '[{"min_qty":200,"unit_price_centavos":4300}]', 200, 10, 'Pick up in Iloilo City', current_date + 5)
  returning id
) select tests.set_id('q_tess', id) from x;
reset role;

select tests.login('carol');
set role authenticated;
select tests.fails(format('select public.accept_requirement_quote(%L)', tests.id('q_sam')), 'only the buyer can accept a quote', 'Only the buyer');
reset role;
select tests.login('bob');
set role authenticated;
select public.accept_requirement_quote(tests.id('q_sam'));
select tests.ok((select status from public.my_buying_requirements where id = tests.id('req')) = 'awarded'
  and (select accepted_quote_id from public.my_buying_requirements where id = tests.id('req')) = tests.id('q_sam'), 'accepting a quote awards the requirement');
select tests.ok((select status from public.requirement_quote_board where id = tests.id('q_tess')) = 'not_chosen', 'the other quote is marked not chosen');
select tests.fails(format('select public.accept_requirement_quote(%L)', tests.id('q_tess')), 'a second quote cannot be accepted', 'no longer');
-- Reorder from the accepted quote: a new requirement, invited to the same supplier.
with x as (
  insert into public.buying_requirements (product, category, quantity, unit, delivery_psgc, needed_by, visibility, invited_listing_ids, reorder_of)
  values ('Dried mango', 'food-and-beverage', 500, 'packs', '0603000000', current_date + 40, 'invited', array[tests.id('sam')], tests.id('req'))
  returning id
) select tests.set_id('re', id) from x;
select tests.ok((select reorder_of from public.my_buying_requirements where id = tests.id('re')) = tests.id('req'), 'a reorder points to the first requirement');
select tests.fails(format($$insert into public.buying_requirements (product, category, quantity, delivery_psgc, needed_by, reorder_of) values ('X', 'retail', 5, '0603000000', current_date + 5, %L)$$, tests.id('inv')),
  'a reorder needs an accepted quote', 'reorder');
select public.close_buying_requirement(tests.id('inv'));
select tests.ok((select status from public.my_buying_requirements where id = tests.id('inv')) = 'closed', 'the buyer can close a requirement');
reset role;

select tests.login('tess');
set role authenticated;
select tests.ok((select my_quote_status from public.requirements_for_me where id = tests.id('req')) = 'not_chosen', 'a supplier who was not chosen sees the outcome');
select tests.fails(format($$update public.requirement_quotes set note = 'late change' where id = %L$$, tests.id('q_tess')), 'a decided quote cannot be revised', 'no longer');
reset role;
select tests.login('nina');
set role authenticated;
select tests.ok((select status from public.requirement_quote_board where id = tests.id('q_nina')) = 'not_chosen', 'closing marks open quotes not chosen');
select tests.fails(format($$insert into public.requirement_quotes (requirement_id, listing_id, tiers, min_order_qty, lead_time_days, delivery_terms, valid_until) values (%L, %L, '[{"min_qty":1,"unit_price_centavos":1}]', 1, 1, 'Late', current_date + 3)$$, tests.id('inv'), tests.id('nina')),
  'a closed requirement takes no quotes');
reset role;
select tests.login('sam');
set role authenticated;
select tests.ok(tests.count(format('select 1 from public.requirements_for_me where id = %L', tests.id('re'))) = 1, 'the reorder reaches the chosen supplier');
reset role;

-- =============================================================================================================
-- Structure
-- =============================================================================================================
select tests.ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.buying_requirements'::regclass, 'public.requirement_quotes'::regclass, 'public.requirement_messages'::regclass)),
  'all three tables have row level security on');
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon'
    and table_name in ('buying_requirements', 'requirement_quotes', 'requirement_messages', 'my_buying_requirements', 'requirements_for_me', 'requirement_quote_board')
), 'visitors have no grants on requirements, quotes or messages');

select 'All buying requirement RLS tests passed' as result;
rollback;
