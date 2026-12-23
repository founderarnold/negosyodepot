-- Behaviour tests for supabase/migrations/20261227000001_inbox_reply_counts_read.sql: replying counts as reading.
-- (Setup copied from inbox_rls.sql.)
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
-- A franchisor answers straight from the lead (never opening the Inbox): their unread count goes to 0.
-- =============================================================================================================
select tests.login('bob');
set role authenticated;
with x as (
  insert into public.franchise_leads (listing_id, kind, message) values ('11111111-0000-4000-8000-000000000001', 'question', 'Magkano po ang kiosk package?') returning id
) select tests.set_id('lead', id) from x;
reset role;
-- One transaction here, so move the inquiry a minute back, as if the franchisor answers later.
update public.inbox_items set created_at = created_at - interval '1 minute' where thread_id = tests.id('lead');

select tests.login('fran');
set role authenticated;
select tests.ok(tests.unread('franchise_lead', tests.id('lead')) = 1, 'the franchisor has 1 unread inquiry');
update public.franchise_leads set reply = 'Nasa disclosure card po ang presyo. Tawagan ko po kayo.' where id = tests.id('lead');
select tests.ok(tests.unread('franchise_lead', tests.id('lead')) = 0, 'after replying (without opening the Inbox) the franchisor has 0 unread');
select tests.ok((select sum(unread) from public.my_inbox) = 0, 'the franchisor''s Inbox total is 0, so FLAME PH gets 0 too');
reset role;

select tests.login('bob');
set role authenticated;
select tests.ok(tests.unread('franchise_lead', tests.id('lead')) = 1, 'the reply is still 1 unread for the buyer');
select public.mark_inbox_read('franchise_lead', tests.id('lead'));
select tests.ok(tests.unread('franchise_lead', tests.id('lead')) = 0, 'opening it still marks it read');
reset role;

-- Nobody else sees it; the view still runs with the member's own rights.
select tests.login('eve');
set role authenticated;
select tests.ok(tests.unread('franchise_lead', tests.id('lead')) = -1, 'another member does not see the conversation');
reset role;
select tests.ok((select reloptions::text like '%security_invoker=true%' from pg_class where oid = 'public.my_inbox'::regclass), 'my_inbox still runs with the member''s own rights');
select tests.ok(not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon' and table_name = 'my_inbox'), 'visitors still have no grants on my_inbox');

select 'All inbox reply tests passed' as result;
rollback;
