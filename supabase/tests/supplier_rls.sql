-- Behaviour tests for supabase/migrations/20261221000001_supplier_profile.sql (run after the listings migration).
-- Made-up subjects only: sam (supplier), bob and carol (buyers), rita (reviewer), adam (admin).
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

-- =============================================================================================================
-- Capability profile: fixed shapes, and review needs the basics
-- =============================================================================================================
select tests.login('sam');
set role authenticated;

with x as (
  insert into public.listings (listing_type, title, category, area_name, area_level)
  values ('supplier_capability', 'Example Foods: dried mango and banana chips', 'food-and-beverage', 'Nationwide', 'national') returning id
) select tests.set_id('sup', id) from x;

insert into public.listing_supplier_capability (listing_id, capability_kind) values (tests.id('sup'), 'manufacturer');

select tests.fails(format($$update public.listing_supplier_capability set moq_price_tiers = '[{"min_qty":500,"unit_price_centavos":4000},{"min_qty":100,"unit_price_centavos":4500}]' where listing_id = %L$$, tests.id('sup')),
  'price tiers must go up in quantity');
select tests.fails(format($$update public.listing_supplier_capability set moq_price_tiers = '[{"min_qty":0,"unit_price_centavos":4000}]' where listing_id = %L$$, tests.id('sup')),
  'a price tier needs a quantity of at least 1');
select tests.fails(format($$update public.listing_supplier_capability set moq_price_tiers = '[{"min_qty":10,"unit_price_centavos":-1}]' where listing_id = %L$$, tests.id('sup')),
  'a price cannot be negative');
select tests.fails(format($$update public.listing_supplier_capability set certifications = '[{"kind":"fda_lto","ref":"LTO-1","status":"reviewed"}]' where listing_id = %L$$, tests.id('sup')),
  'a supplier cannot mark a certification as reviewed');
select tests.fails(format($$update public.listing_supplier_capability set certifications = '[{"kind":"other"}]' where listing_id = %L$$, tests.id('sup')),
  'an "other" certification needs a name');
select tests.fails(format($$update public.listing_supplier_capability set delivery_psgc = '{"0603"}' where listing_id = %L$$, tests.id('sup')),
  'delivery areas must be 10-digit PSGC codes');
select tests.fails(format($$update public.listing_supplier_capability set marketplaceph_url = 'https://example.com/store' where listing_id = %L$$, tests.id('sup')),
  'the store link must go to MarketplacePH');
select tests.fails(format('select public.submit_listing_for_review(%L)', tests.id('sup')),
  'an incomplete supplier profile cannot go to review', 'Finish your supplier profile first');

update public.listing_supplier_capability set
  product_lines = '{"Dried mango","Banana chips"}', min_order_qty = 100, min_order_unit = 'packs',
  moq_price_tiers = '[{"min_qty":100,"unit":"packs","unit_price_centavos":4500},{"min_qty":500,"unit":"packs","unit_price_centavos":4000}]',
  capacity_band = '1k_10k', capacity_unit = 'packs', lead_time_days = 7,
  delivery_psgc = '{"0600000000","0603000000"}', sample_policy = 'paid_credited',
  certifications = '[{"kind":"fda_lto","ref":"LTO-3000000123456"},{"kind":"other","label":"Barangay clearance"}]',
  marketplaceph_url = 'https://www.marketplaceph.com/store/example-foods'
where listing_id = tests.id('sup');
select tests.ok((select samples_available from public.listing_supplier_capability where listing_id = tests.id('sup')), 'samples available follows the sample policy');
select tests.ok(cardinality(nd_private.supplier_profile_missing(tests.id('sup'))) = 0, 'the supplier profile is complete');
select tests.set_id('review', public.submit_listing_for_review(tests.id('sup')));

-- A second supplier that sends no samples, and a draft, for the request checks.
with x as (
  insert into public.listings (listing_type, title, category) values ('supplier_capability', 'Example Packaging: kraft boxes', 'retail') returning id
) select tests.set_id('nosample', id) from x;
insert into public.listing_supplier_capability (listing_id, capability_kind, product_lines, min_order_qty, moq_price_tiers, capacity_band, lead_time_days, delivery_nationwide, sample_policy)
values (tests.id('nosample'), 'distributor', '{"Kraft boxes"}', 1000, '[{"min_qty":1000,"unit_price_centavos":800}]', '10k_100k', 14, true, 'none');
select tests.set_id('review2', public.submit_listing_for_review(tests.id('nosample')));
with x as (
  insert into public.listings (listing_type, title, category) values ('supplier_capability', 'Example draft supplier', 'retail') returning id
) select tests.set_id('draft', id) from x;

reset role;
select tests.login('adam');
set role authenticated;
select public.assign_listing_review(tests.id('review'), 'rita');
select public.assign_listing_review(tests.id('review2'), 'rita');
reset role;
select tests.login('rita');
set role authenticated;
select public.decide_listing_review(tests.id('review'), 'approved');
select public.decide_listing_review(tests.id('review2'), 'approved');
reset role;
select tests.ok((select status from public.listings where id = tests.id('sup')) = 'published', 'the reviewed supplier profile is published');

select tests.logout();
set role anon;
select tests.ok((select capacity_band from public.listing_supplier_capability where listing_id = tests.id('sup')) = '1k_10k',
  'visitors can read a published supplier profile');
select tests.ok(tests.count(format('select 1 from public.listing_supplier_capability where listing_id = %L', tests.id('draft'))) = 0,
  'visitors cannot read a draft supplier profile');

-- =============================================================================================================
-- Requests: signed-in buyers ask published suppliers; one open request of each kind
-- =============================================================================================================
select tests.fails(format($$insert into public.supplier_requests (listing_id, kind, product, quantity) values (%L, 'quote', 'Dried mango', 200)$$, tests.id('sup')),
  'a visitor who is not signed in cannot send a request');
select tests.fails('select 1 from public.supplier_requests', 'a visitor cannot read requests');
reset role;

select tests.login('bob');
set role authenticated;
with x as (
  insert into public.supplier_requests (listing_id, kind, product, quantity, unit, needed_by, delivery_psgc, delivery_area, message, contact_note)
  values (tests.id('sup'), 'quote', 'Dried mango', 300, 'packs', current_date + 30, '0603000000', 'Iloilo', 'For our pasalubong shop.', 'Messenger: bob.example')
  returning id
) select tests.set_id('req', id) from x;
select tests.ok((select status from public.supplier_requests where id = tests.id('req')) = 'open', 'a new request starts open');
select tests.ok((select listing_title from public.supplier_requests where id = tests.id('req')) like 'Example Foods%', 'the request keeps the supplier''s title');
select tests.fails(format($$insert into public.supplier_requests (listing_id, kind, product, quantity) values (%L, 'quote', 'Banana chips', 100)$$, tests.id('sup')),
  'a buyer cannot open a second quote request with the same supplier');
select tests.fails(format($$insert into public.supplier_requests (listing_id, kind, product) values (%L, 'quote', 'Banana chips')$$, tests.id('nosample')),
  'a quote request needs a quantity');
insert into public.supplier_requests (listing_id, kind, product, message) values (tests.id('sup'), 'sample', 'Dried mango', 'Two packs to taste, please.');
select tests.fails(format($$insert into public.supplier_requests (listing_id, kind, product) values (%L, 'sample', 'Kraft boxes')$$, tests.id('nosample')),
  'a sample request is refused when the supplier sends no samples', 'does not send samples');
select tests.fails(format($$insert into public.supplier_requests (listing_id, kind, product, quantity) values (%L, 'quote', 'Anything', 5)$$, tests.id('draft')),
  'nobody can ask a draft supplier', 'published supplier');
select tests.fails(format($$insert into public.supplier_requests (listing_id, kind, product, quantity, buyer_subject) values (%L, 'quote', 'Pretending', 5, 'carol')$$, tests.id('nosample')),
  'a buyer cannot send a request as someone else');
select tests.ok(tests.count('select 1 from public.my_supplier_requests') = 2, 'the buyer sees their own two requests');
select tests.ok(tests.count('select 1 from public.supplier_request_inbox') = 0, 'the buyer has nothing in the supplier inbox');
select tests.fails('select buyer_subject from public.supplier_requests', 'nobody reads the private member codes on a request');
update public.supplier_requests set status = 'closed', reply = 'answered by myself' where id = tests.id('req');
reset role;
select tests.ok((select status from public.supplier_requests where id = tests.id('req')) = 'open'
  and (select reply from public.supplier_requests where id = tests.id('req')) is null, 'a buyer cannot answer their own request');

select tests.login('sam');
set role authenticated;
select tests.fails(format($$insert into public.supplier_requests (listing_id, kind, product, quantity) values (%L, 'quote', 'Dried mango', 5)$$, tests.id('sup')),
  'a supplier cannot ask their own listing', 'own listing');

-- =============================================================================================================
-- Inbox: the supplier answers; what the buyer sent cannot change
-- =============================================================================================================
select tests.ok(tests.count('select 1 from public.supplier_request_inbox') = 2, 'the supplier sees both requests in the inbox');
select tests.ok((select contact_note from public.supplier_request_inbox where id = tests.id('req')) = 'Messenger: bob.example',
  'the supplier sees how to reach the buyer');
update public.supplier_requests set reply = 'Yes. ₱44 a pack for 300, delivered to Iloilo in 7 days.', quoted_unit_price_centavos = 4400, quote_valid_until = current_date + 14
where id = tests.id('req');
select tests.ok((select status from public.supplier_requests where id = tests.id('req')) = 'answered'
  and (select replied_at from public.supplier_requests where id = tests.id('req')) is not null, 'a reply marks the request answered');
select tests.fails(format($$update public.supplier_requests set quantity = 1 where id = %L$$, tests.id('req')),
  'the supplier cannot change what the buyer sent');
select tests.fails(format($$update public.supplier_requests set status = 'paid' where id = %L$$, tests.id('req')),
  'only open, answered, declined and closed are allowed');
select tests.fails(format('delete from public.supplier_requests where id = %L', tests.id('req')), 'requests are never deleted');
reset role;

select tests.login('bob');
set role authenticated;
select tests.ok((select quoted_unit_price_centavos from public.my_supplier_requests where id = tests.id('req')) = 4400,
  'the buyer reads the supplier''s quote');
-- After the first request is answered, the buyer may ask again.
insert into public.supplier_requests (listing_id, kind, product, quantity) values (tests.id('sup'), 'quote', 'Banana chips', 200);
select tests.ok(tests.count('select 1 from public.my_supplier_requests') = 3, 'a new quote request is allowed once the first is answered');
reset role;

select tests.login('carol');
set role authenticated;
select tests.ok(tests.count('select 1 from public.supplier_requests') = 0, 'another member sees no one else''s requests');
select tests.ok(tests.count('select 1 from public.supplier_request_inbox') + tests.count('select 1 from public.my_supplier_requests') = 0,
  'another member has an empty inbox and no sent requests');
update public.supplier_requests set status = 'declined' where id = tests.id('req');
reset role;
select tests.ok((select status from public.supplier_requests where id = tests.id('req')) = 'answered', 'another member cannot answer the request');

-- =============================================================================================================
-- Structure
-- =============================================================================================================
select tests.ok((select relrowsecurity from pg_class where oid = 'public.supplier_requests'::regclass), 'supplier_requests has row level security on');
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and table_name in ('supplier_requests', 'my_supplier_requests', 'supplier_request_inbox') and grantee = 'anon'
), 'visitors have no grants on requests');

select 'All supplier RLS tests passed' as result;
rollback;
