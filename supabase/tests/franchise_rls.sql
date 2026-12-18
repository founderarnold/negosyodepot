-- Behaviour tests for supabase/migrations/20261219000001_franchise.sql (run after the listings migration).
-- Made-up subjects only: alice (franchisor), bob and carol (buyers), rita (reviewer), adam (admin).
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
-- Disclosure card: package tiers have a fixed shape, and review needs a complete card
-- =============================================================================================================
select tests.login('alice');
set role authenticated;

with x as (
  insert into public.listings (listing_type, title, category, area_name, area_level, psgc_code)
  values ('franchise', 'Example milk tea franchise', 'food-and-beverage', 'Iloilo', 'province', '0603000000') returning id
) select tests.set_id('fr', id) from x;

insert into public.listing_franchise (listing_id, brand_name) values (tests.id('fr'), 'Example Tea');

select tests.fails(format($$update public.listing_franchise set package_tiers = '[{"format":"truck","name":"Truck","investment_min_centavos":1,"investment_max_centavos":2}]' where listing_id = %L$$, tests.id('fr')),
  'a tier format other than cart, kiosk, inline or master is refused');
select tests.fails(format($$update public.listing_franchise set package_tiers = '[{"format":"master","name":"Master","investment_min_centavos":100,"investment_max_centavos":200}]' where listing_id = %L$$, tests.id('fr')),
  'a master franchise needs a province or region');
select tests.fails(format($$update public.listing_franchise set package_tiers = '[{"format":"cart","name":"Cart","investment_min_centavos":500,"investment_max_centavos":100}]' where listing_id = %L$$, tests.id('fr')),
  'a tier''s lowest investment cannot be above its highest');
select tests.fails(format($$update public.listing_franchise set working_capital_min_centavos = 9, working_capital_max_centavos = 1 where listing_id = %L$$, tests.id('fr')),
  'working capital range must be in order');

select tests.fails(format('select public.submit_listing_for_review(%L)', tests.id('fr')),
  'an incomplete disclosure card cannot go to review', 'Finish the disclosure card first');

update public.listing_franchise set
  total_investment_min_centavos = 15000000, total_investment_max_centavos = 120000000,
  working_capital_min_centavos = 3000000, working_capital_max_centavos = 10000000,
  franchise_fee_centavos = 5000000, royalty_percent = 5, marketing_fee_note = '₱2,000 a month',
  contract_term_years = 5, renewal_note = 'Renew for 5 years with a ₱25,000 renewal fee',
  territory_note = 'No other outlet within 1 km', required_suppliers = 'Tea base and cups from the franchisor',
  training_note = '5 days of store training and a launch visit', outlets_operating = 12, outlets_closed = 2,
  package_tiers = '[{"format":"cart","name":"Cart","investment_min_centavos":15000000,"investment_max_centavos":20000000},
                    {"format":"master","name":"Master franchise, Iloilo","investment_min_centavos":100000000,"investment_max_centavos":120000000,"territory_level":"province","territory_name":"Iloilo"}]'
where listing_id = tests.id('fr');
select tests.ok(cardinality(nd_private.franchise_disclosure_missing(tests.id('fr'))) = 0, 'the disclosure card is complete');
select tests.set_id('review', public.submit_listing_for_review(tests.id('fr')));

-- A second draft stays unpublished, for the "only published listings get leads" check.
with x as (
  insert into public.listings (listing_type, title, category) values ('franchise', 'Example draft franchise', 'retail') returning id
) select tests.set_id('draft', id) from x;

reset role;
select tests.login('adam');
set role authenticated;
select public.assign_listing_review(tests.id('review'), 'rita');
reset role;
select tests.login('rita');
set role authenticated;
select public.decide_listing_review(tests.id('review'), 'approved');
reset role;
select tests.ok((select status from public.listings where id = tests.id('fr')) = 'published', 'the reviewed franchise is published');

-- =============================================================================================================
-- Leads: signed-in buyers ask about published franchises; one open lead of each kind
-- =============================================================================================================
select tests.logout();
set role anon;
select tests.fails(format($$insert into public.franchise_leads (listing_id, kind, message) values (%L, 'question', 'Is Iloilo city still open?')$$, tests.id('fr')),
  'a visitor who is not signed in cannot send a lead');
select tests.fails('select 1 from public.franchise_leads', 'a visitor cannot read leads');
reset role;

select tests.login('bob');
set role authenticated;
with x as (
  insert into public.franchise_leads (listing_id, kind, message, budget_max_centavos, area_name, timeline, preferred_tier, contact_note)
  values (tests.id('fr'), 'question', 'Is a cart allowed inside a school?', 25000000, 'Iloilo City', '3_months', 'cart', 'Messenger: bob.example')
  returning id
) select tests.set_id('lead', id) from x;
select tests.ok((select stage from public.franchise_leads where id = tests.id('lead')) = 'inquiry', 'a new lead starts as an inquiry');
select tests.fails(format($$insert into public.franchise_leads (listing_id, kind, message) values (%L, 'question', 'Asking the same thing again')$$, tests.id('fr')),
  'a buyer cannot open a second question on the same listing');
insert into public.franchise_leads (listing_id, kind, message, timeline)
values (tests.id('fr'), 'discovery_call', 'I would like a call on Saturday morning', 'now');
select tests.ok(tests.count('select 1 from public.franchise_leads') = 2, 'the buyer sees their own two leads');
select tests.fails(format($$insert into public.franchise_leads (listing_id, kind, message, buyer_subject) values (%L, 'question', 'Pretending to be carol', 'carol')$$, tests.id('fr')),
  'a buyer cannot send a lead as someone else');
select tests.fails(format($$insert into public.franchise_leads (listing_id, kind, message) values (%L, 'question', 'Is this one open yet?')$$, tests.id('draft')),
  'nobody can send a lead on a draft listing', 'published franchise');
update public.franchise_leads set stage = 'signed' where id = tests.id('lead');
select tests.ok((select stage from public.franchise_leads where id = tests.id('lead')) = 'inquiry', 'a buyer cannot move their own lead');
update public.franchise_leads set owner_note = 'written by the buyer' where id = tests.id('lead');
reset role;
select tests.ok((select owner_note from public.franchise_leads where id = tests.id('lead')) is null, 'a buyer cannot write the franchisor''s note');
set role authenticated;
select tests.fails('select owner_note from public.franchise_leads', 'a buyer cannot read the franchisor''s private note');
select tests.ok(tests.count('select 1 from public.franchise_pipeline') = 0, 'a buyer sees nothing in the pipeline view');
reset role;

select tests.login('alice');
set role authenticated;
select tests.fails(format($$insert into public.franchise_leads (listing_id, kind, message) values (%L, 'question', 'Asking myself a question')$$, tests.id('fr')),
  'a franchisor cannot send a lead on their own listing', 'own listing');

-- =============================================================================================================
-- Pipeline: the franchisor moves the lead and replies; every move is recorded
-- =============================================================================================================
select tests.ok(tests.count('select 1 from public.franchise_pipeline') = 2, 'the franchisor sees both leads in the pipeline');
select tests.ok((select budget_max_centavos from public.franchise_pipeline where id = tests.id('lead')) = 25000000
  and (select area_name from public.franchise_pipeline where id = tests.id('lead')) = 'Iloilo City'
  and (select timeline from public.franchise_pipeline where id = tests.id('lead')) = '3_months',
  'the pipeline shows the buyer''s budget, area and timeline');
update public.franchise_leads set stage = 'call', owner_note = 'Called, wants a school location', reply = 'Yes, with the school''s written permission.'
where id = tests.id('lead');
update public.franchise_leads set stage = 'site_check' where id = tests.id('lead');
update public.franchise_leads set stage = 'lost', lost_reason = 'Budget too small for the area' where id = tests.id('lead');
update public.franchise_leads set stage = 'offer' where id = tests.id('lead');
select tests.ok((select lost_reason from public.franchise_leads where id = tests.id('lead')) is null, 'moving out of lost clears the reason');
select tests.ok((select owner_note from public.franchise_pipeline where id = tests.id('lead')) like 'Called%', 'the franchisor reads their own note');
select tests.ok(tests.count(format('select 1 from public.franchise_lead_events where lead_id = %L', tests.id('lead'))) = 5,
  'every stage change is recorded (created, call, site check, lost, offer)');
select tests.fails(format($$update public.franchise_leads set message = 'Changed what the buyer said' where id = tests.id('lead')$$),
  'the franchisor cannot change what the buyer sent');
select tests.fails(format($$update public.franchise_leads set stage = 'won' where id = %L$$, tests.id('lead')),
  'only the six pipeline stages are allowed');
select tests.fails(format('delete from public.franchise_leads where id = %L', tests.id('lead')), 'leads are never deleted');
reset role;

select tests.login('bob');
set role authenticated;
select tests.ok((select reply from public.my_franchise_inquiries where id = tests.id('lead')) like 'Yes,%'
  and (select replied_at from public.my_franchise_inquiries where id = tests.id('lead')) is not null,
  'the buyer reads the franchisor''s reply');
select tests.ok(tests.count(format('select 1 from public.franchise_lead_events where lead_id = %L', tests.id('lead'))) = 5,
  'the buyer sees the lead''s history');
reset role;

select tests.login('carol');
set role authenticated;
select tests.ok(tests.count('select 1 from public.franchise_leads') = 0, 'another member sees no one else''s leads');
select tests.ok(tests.count('select 1 from public.franchise_lead_events') = 0, 'another member sees no one else''s lead history');
select tests.ok(tests.count('select 1 from public.my_franchise_inquiries') = 0, 'another member has no inquiries');
select tests.ok((select count(*) from public.franchise_leads where id = tests.id('lead')) = 0, 'another member cannot open the lead by id');
update public.franchise_leads set stage = 'signed' where id = tests.id('lead');
reset role;
select tests.ok((select stage from public.franchise_leads where id = tests.id('lead')) = 'offer', 'another member cannot move the lead');

-- =============================================================================================================
-- Structure
-- =============================================================================================================
select tests.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'franchise%' and not c.relrowsecurity
), 'every franchise table has row level security on');
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and table_name like 'franchise%' and grantee = 'anon'
), 'visitors have no grants on leads');

select 'All franchise RLS tests passed' as result;
rollback;
