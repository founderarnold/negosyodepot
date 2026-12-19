-- Behaviour tests for supabase/migrations/20261223000001_service_packages.sql (run after the supplier profile migration).
-- Made-up subjects only: pat (professional), bob (client), carol (another member), rita (reviewer), adam (admin).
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
-- Packages: fixed shapes, and review needs scope, exclusions, price, timeline and what the client provides
-- =============================================================================================================
select tests.login('pat');
set role authenticated;

with x as (
  insert into public.listings (listing_type, title, summary, category, area_name, area_level)
  values ('service_package', 'Example CPA: bookkeeping clean-up before a sale', 'Get your books ready for a buyer.', 'services', 'Nationwide', 'national') returning id
) select tests.set_id('pkg', id) from x;
insert into public.listing_service_package (listing_id, service_kind, scope_summary, delivery_mode)
values (tests.id('pkg'), 'Accountant (CPA)', 'Clean up 12 months of sales and expense records into a simple ledger.', 'online');

select tests.fails(format($$update public.listing_service_package set needs = '{"fly_to_the_moon"}' where listing_id = %L$$, tests.id('pkg')),
  'only the listed journey steps are allowed');
select tests.fails(format($$update public.listing_service_package set price_min_centavos = 900000, price_max_centavos = 500000 where listing_id = %L$$, tests.id('pkg')),
  'the lowest price cannot be above the highest');
select tests.fails(format($$update public.listing_service_package set timeline_min_days = 30, timeline_max_days = 10 where listing_id = %L$$, tests.id('pkg')),
  'the shortest timeline cannot be above the longest');
select tests.fails(format($$update public.listing_service_package set areas_psgc = '{"0603"}' where listing_id = %L$$, tests.id('pkg')),
  'work areas must be 10-digit PSGC codes');
select tests.fails(format($$update public.listing_service_package set service_category = 'astrology' where listing_id = %L$$, tests.id('pkg')),
  'only FLAME PH service categories are allowed');
select tests.fails(format('select public.submit_listing_for_review(%L)', tests.id('pkg')),
  'an incomplete package cannot go to review', 'Finish your service package first');

update public.listing_service_package set
  service_category = 'accounting_tax', needs = '{"prepare_records"}',
  deliverables = '{"Monthly ledger for 12 months","Simple profit and loss summary"}',
  exclusions = 'Tax filing, audits and BIR penalties are not included.',
  price_min_centavos = 1500000, price_max_centavos = 2500000, timeline_min_days = 7, timeline_max_days = 14,
  client_provides = '{"Sales receipts or POS reports","Bank statements"}', free_consult = true,
  scope_summary = 'We guarantee BIR approval of your books.'
where listing_id = tests.id('pkg');
select tests.fails(format('select public.submit_listing_for_review(%L)', tests.id('pkg')),
  'a package that promises a government approval cannot go to review', 'no promise of an approval');
update public.listing_service_package set scope_summary = 'Clean up 12 months of sales and expense records into a simple ledger.'
where listing_id = tests.id('pkg');
select tests.ok((select price_centavos = 1500000 and price_is_starting and turnaround_days = 14
                 from public.listing_service_package where listing_id = tests.id('pkg')), 'the older price and turnaround columns follow');
select tests.ok(cardinality(nd_private.service_package_missing(tests.id('pkg'))) = 0, 'the package is complete');
select tests.set_id('review', public.submit_listing_for_review(tests.id('pkg')));

-- On-site work needs an area.
with x as (
  insert into public.listings (listing_type, title, category) values ('service_package', 'Example draft: kitchen layout visit', 'services') returning id
) select tests.set_id('draft', id) from x;
insert into public.listing_service_package (listing_id, service_kind, scope_summary, delivery_mode, service_category, needs, deliverables,
  exclusions, price_min_centavos, timeline_max_days, client_provides)
values (tests.id('draft'), 'Food safety consultant', 'One visit to check the kitchen layout before you file.', 'on_site', 'food_safety_testing',
  '{"fda_lto"}', '{"Written layout notes"}', 'Filing fees are not included.', 500000, 5, '{"Floor plan"}');
select tests.ok(nd_private.service_package_missing(tests.id('draft')) = array['where you work'], 'on-site work needs an area or nationwide');

reset role;
select tests.login('adam');
set role authenticated;
select public.assign_listing_review(tests.id('review'), 'rita');
reset role;
select tests.login('rita');
set role authenticated;
select public.decide_listing_review(tests.id('review'), 'approved');
reset role;
select tests.ok((select status from public.listings where id = tests.id('pkg')) = 'published', 'the reviewed package is published');

select tests.logout();
set role anon;
select tests.ok((select exclusions from public.listing_service_package where listing_id = tests.id('pkg')) like 'Tax filing%',
  'visitors can read a published package, with what is not included');
select tests.ok(tests.count(format('select 1 from public.listing_service_package where listing_id = %L', tests.id('draft'))) = 0,
  'visitors cannot read a draft package');

-- =============================================================================================================
-- Consults: signed-in members ask published packages; one live consult per package
-- =============================================================================================================
select tests.fails(format($$insert into public.service_consults (listing_id, about) values (%L, 'I want to sell my carinderia next year.')$$, tests.id('pkg')),
  'a visitor who is not signed in cannot ask for a consult');
select tests.fails('select 1 from public.service_consults', 'a visitor cannot read consults');
reset role;

select tests.login('bob');
set role authenticated;
with x as (
  insert into public.service_consults (listing_id, need, about, preferred_mode, area_psgc, area_name, contact_note)
  values (tests.id('pkg'), 'prepare_records', 'I want to sell my carinderia next year. My records are in notebooks.', 'online', '0603000000', 'Iloilo', 'Messenger: bob.example')
  returning id
) select tests.set_id('consult', id) from x;
select tests.ok((select status from public.service_consults where id = tests.id('consult')) = 'open', 'a new consult starts open');
select tests.ok((select listing_title from public.service_consults where id = tests.id('consult')) like 'Example CPA%', 'the consult keeps the package title');
select tests.fails(format($$insert into public.service_consults (listing_id, about) values (%L, 'Asking a second time, same package.')$$, tests.id('pkg')),
  'a client cannot open a second live consult on the same package');
select tests.fails(format($$insert into public.service_consults (listing_id, about) values (%L, 'Is this draft available?')$$, tests.id('draft')),
  'nobody can ask about a draft package', 'published service package');
select tests.fails(format($$insert into public.service_consults (listing_id, about) values (%L, 'hi')$$, tests.id('pkg')),
  'a consult needs a few words about the need');
select tests.fails('select client_subject from public.service_consults', 'nobody reads the private member codes on a consult');
select tests.ok(tests.count('select 1 from public.my_service_consults') = 1, 'the client sees their consult');
select tests.ok(tests.count('select 1 from public.service_consult_inbox') = 0, 'the client has nothing in the professional inbox');
select tests.fails(format($$update public.service_consults set status = 'agreed' where id = %L$$, tests.id('consult')),
  'the client cannot mark the consult agreed', 'cannot move');
select tests.fails(format($$update public.service_consults set about = 'Changed my mind about everything.' where id = %L$$, tests.id('consult')),
  'the client cannot rewrite what was sent');
insert into public.service_consult_messages (consult_id, body) values (tests.id('consult'), 'I can send photos of the notebooks.');
select tests.fails(format($$insert into public.service_consult_messages (consult_id, body, author_subject) values (%L, 'Pretending', 'pat')$$, tests.id('consult')),
  'nobody writes as someone else');
reset role;

select tests.login('pat');
set role authenticated;
select tests.fails(format($$insert into public.service_consults (listing_id, about) values (%L, 'Asking my own package something.')$$, tests.id('pkg')),
  'a professional cannot ask their own package', 'own listing');
select tests.ok(tests.count('select 1 from public.service_consult_inbox') = 1, 'the professional sees the consult in the inbox');
select tests.ok((select contact_note from public.service_consult_inbox where id = tests.id('consult')) = 'Messenger: bob.example',
  'the professional sees how to reach the client');
insert into public.service_consult_messages (consult_id, body) values (tests.id('consult'), 'Yes, photos are fine. Can we talk on Monday?');
select tests.ok((select status from public.service_consults where id = tests.id('consult')) = 'talking', 'the professional''s answer moves the consult to talking');
select tests.ok((select string_agg(author_side, ',' order by created_at) from public.service_consult_messages where consult_id = tests.id('consult')) = 'client,provider',
  'each message is marked with its side');
select tests.fails(format($$update public.service_consult_messages set body = 'edited' where consult_id = %L$$, tests.id('consult')),
  'messages cannot be changed');
select tests.fails(format('delete from public.service_consults where id = %L', tests.id('consult')), 'consults are never deleted');
update public.service_consults set status = 'agreed' where id = tests.id('consult');
select tests.ok((select status from public.service_consults where id = tests.id('consult')) = 'agreed', 'the professional marks that both agreed to go ahead');
select tests.fails(format($$update public.service_consults set status = 'open' where id = %L$$, tests.id('consult')),
  'an agreed consult does not go back to open', 'cannot move');
reset role;

select tests.login('carol');
set role authenticated;
select tests.ok(tests.count('select 1 from public.service_consults') + tests.count('select 1 from public.service_consult_messages') = 0,
  'another member sees no one else''s consults or messages');
select tests.fails(format($$insert into public.service_consult_messages (consult_id, body) values (%L, 'Can I join?')$$, tests.id('consult')),
  'another member cannot write in the thread');
update public.service_consults set status = 'closed' where id = tests.id('consult');
reset role;
select tests.ok((select status from public.service_consults where id = tests.id('consult')) = 'agreed', 'another member cannot close the consult');

select tests.login('bob');
set role authenticated;
update public.service_consults set status = 'closed' where id = tests.id('consult');
select tests.ok((select status = 'closed' and closed_by = 'client' from public.my_service_consults where id = tests.id('consult')), 'the client closes it when the work is done');
select tests.fails(format($$insert into public.service_consult_messages (consult_id, body) values (%L, 'One more thing')$$, tests.id('consult')),
  'nobody writes in a closed consult', 'closed');
insert into public.service_consults (listing_id, about) values (tests.id('pkg'), 'A new question for a second business I own.');
select tests.ok(tests.count('select 1 from public.my_service_consults') = 2, 'a new consult is allowed once the first is closed');
reset role;

-- =============================================================================================================
-- Structure
-- =============================================================================================================
select tests.ok((select relrowsecurity from pg_class where oid = 'public.service_consults'::regclass)
            and (select relrowsecurity from pg_class where oid = 'public.service_consult_messages'::regclass), 'consult tables have row level security on');
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon'
    and table_name in ('service_consults', 'service_consult_messages', 'my_service_consults', 'service_consult_inbox')
), 'visitors have no grants on consults');

select 'All service package RLS tests passed' as result;
rollback;
