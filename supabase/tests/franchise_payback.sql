-- Checks for supabase/migrations/20261226000001_franchise_payback.sql. Made-up subject alice. Rolls back.
-- Run with: npm run test:db
\set ON_ERROR_STOP 1
begin;

create schema tests;
create function tests.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', label; end if;
  raise notice 'ok - %', label;
end $$;
create function tests.fails(stmt text, label text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then raise notice 'ok - % (refused: %)', label, sqlerrm; return; end;
  raise exception 'FAILED (was allowed): %', label;
end $$;
create table tests.ids (k text primary key, v uuid);
grant usage on schema tests to authenticated;
grant select, insert on tests.ids to authenticated;
grant execute on all functions in schema tests to authenticated;

select set_config('request.jwt.claims', '{"sub":"alice","role":"authenticated"}', false);
set role authenticated;
with x as (insert into public.listings (listing_type, title, category) values ('franchise', 'Example payback franchise', 'retail') returning id)
insert into tests.ids select 'fr', id from x;
insert into public.listing_franchise (listing_id, brand_name) select v, 'Example Brand' from tests.ids where k = 'fr';

update public.listing_franchise set payback_months_min = 12, payback_months_max = 24, payback_note = 'At 80 cups a day'
  where listing_id = (select v from tests.ids where k = 'fr');
select tests.ok((select payback_months_max = 24 from public.listing_franchise where listing_id = (select v from tests.ids where k = 'fr')),
  'the owner can save a payback range');
select tests.fails(format('update public.listing_franchise set payback_months_min = 30, payback_months_max = 12 where listing_id = %L', (select v from tests.ids where k = 'fr')),
  'a shortest payback longer than the longest is refused');
select tests.fails(format('update public.listing_franchise set payback_months_min = 0 where listing_id = %L', (select v from tests.ids where k = 'fr')),
  'zero months is refused');
select tests.fails(format('update public.listing_franchise set payback_months_max = 241 where listing_id = %L', (select v from tests.ids where k = 'fr')),
  'more than 20 years is refused');

select set_config('request.jwt.claims', '{"sub":"bob","role":"authenticated"}', false);
update public.listing_franchise set payback_months_min = 1 where listing_id = (select v from tests.ids where k = 'fr');
reset role;
select tests.ok((select payback_months_min = 12 from public.listing_franchise where listing_id = (select v from tests.ids where k = 'fr')),
  'another member cannot change the payback range (row level security)');

select 'All payback tests passed' as result;
rollback;
