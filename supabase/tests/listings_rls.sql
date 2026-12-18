-- Behaviour tests for supabase/migrations/20261218000001_listings.sql.
-- Each block checks one rule as a real role (anon or authenticated with a FLAME PH subject).
-- Run with: npm run test:db   (any failure stops with an error naming the rule)
-- Uses made-up subjects only (alice, bob, rita, ruth, adam). Runs in one transaction and rolls back.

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

create function tests.count(q text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from (%s) q', q) into n;
  return n;
end $$;

-- Ids kept between role switches (the test roles cannot write tables of their own).
create table tests.ids (k text primary key, v uuid);
grant select, insert, update on tests.ids to anon, authenticated;
create function tests.id(key text) returns uuid language sql stable as $$ select v from tests.ids where k = key $$;
create function tests.set_id(key text, val uuid) returns void language sql as $$
  insert into tests.ids values (key, val) on conflict (k) do update set v = excluded.v $$;
grant execute on all functions in schema tests to anon, authenticated;

create function tests.login(sub text, role text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', sub, 'role', role)::text, false);
$$;
create function tests.logout() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', false);
$$;

-- Staff are added by the database owner only.
insert into public.listing_staff (subject, role) values ('rita', 'reviewer'), ('ruth', 'reviewer'), ('adam', 'admin');

-- =============================================================================================================
-- Rule 2: only the owner creates and edits, and only while it is a draft
-- =============================================================================================================
select tests.login('alice');
set role authenticated;

with x as (
  insert into public.listings (listing_type, title, category, psgc_code, area_name, area_level)
  values ('franchise', 'Example kiosk franchise', 'food-and-beverage', '1380600000', 'Manila', 'city_municipality')
  returning id)
select tests.set_id('draft', id) from x;
select tests.ok(tests.id('draft') is not null, 'owner creates a draft listing');
select tests.ok((select owner_subject from public.listings where id = tests.id('draft')) = 'alice',
  'owner is taken from the token');

select tests.fails($$insert into public.listings (owner_subject, listing_type, title, category)
  values ('bob', 'franchise', 'Someone else''s listing', 'retail')$$, 'cannot create a listing for another member');
select tests.fails($$insert into public.listings (listing_type, title, category, status)
  values ('franchise', 'Straight to published', 'retail', 'published')$$, 'cannot create a listing as published');
select tests.fails($$insert into public.listings (listing_type, title, category, status)
  values ('franchise', 'Straight to review', 'retail', 'in_review')$$, 'cannot create a listing as in review');

insert into public.listing_franchise (listing_id, brand_name, franchise_fee_centavos)
values (tests.id('draft'), 'Example Brand', 15000000);
select tests.ok((select revision from public.listings where id = tests.id('draft')) = 2,
  'adding details moves the revision on');
select tests.fails(format($$insert into public.listing_pasalo (listing_id, transfer_kind) values (%L, 'lease')$$, tests.id('draft')),
  'detail table must match the listing type');
select tests.fails(format($$update public.listings set owner_subject = 'bob' where id = %L$$, tests.id('draft')),
  'owner cannot hand the listing to someone else');
select tests.fails(format($$update public.listings set revision = 99 where id = %L$$, tests.id('draft')),
  'revision is set by the database only');
update public.listings set summary = 'Kiosk package for malls' where id = tests.id('draft');
select tests.ok((select revision from public.listings where id = tests.id('draft')) = 3,
  'owner edits a draft and the revision moves on');

reset role;
select tests.login('bob');
set role authenticated;
update public.listings set title = 'Taken over by bob' where id = tests.id('draft');
select tests.fails(format($$insert into public.listing_franchise (listing_id, brand_name) values (%L, 'X')$$, tests.id('draft')),
  'another member cannot add details to the listing');
select tests.fails(format($$insert into public.listing_media (listing_id, object_path, alt_text) values (%L, %L, 'A photo')$$,
  tests.id('draft'), tests.id('draft') || '/bob.jpg'), 'another member cannot add photos to the listing');
select tests.fails(format($$insert into storage.objects (bucket_id, name) values ('listing-media', %L)$$,
  tests.id('draft') || '/bob.jpg'), 'another member cannot upload files to the listing');
reset role;
select tests.ok((select title from public.listings where id = tests.id('draft')) = 'Example kiosk franchise',
  'another member cannot edit the listing');

-- =============================================================================================================
-- Rule 3: drafts are seen only by the owner (and, once submitted, by admins and the assigned reviewer)
-- =============================================================================================================
select tests.login('alice');
set role authenticated;
insert into public.listing_media (listing_id, object_path, alt_text) values (tests.id('draft'), tests.id('draft') || '/front.jpg', 'Kiosk front');
insert into storage.objects (bucket_id, name) values ('listing-media', tests.id('draft') || '/front.jpg');
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 1, 'owner sees own draft');
select tests.fails(format($$insert into public.listing_media (listing_id, object_path, alt_text) values (%L, %L, 'Wrong folder')$$,
  tests.id('draft'), gen_random_uuid() || '/x.jpg'), 'a photo row must point inside its listing''s folder');

reset role;
select tests.logout();
set role anon;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 0, 'visitor cannot see a draft');
select tests.ok(tests.count(format('select 1 from public.listing_franchise where listing_id = %L', tests.id('draft'))) = 0, 'visitor cannot see draft details');
select tests.ok(tests.count(format('select 1 from public.listing_media where listing_id = %L', tests.id('draft'))) = 0, 'visitor cannot see draft photo rows');
select tests.ok(tests.count(format($$select 1 from storage.objects where name like %L$$, tests.id('draft') || '/%')) = 0, 'visitor cannot open draft photo files');
select tests.fails($$insert into public.listings (listing_type, title, category) values ('franchise', 'Anonymous listing', 'retail')$$,
  'visitor cannot create listings');

reset role;
select tests.login('alice', 'anon');
set role anon;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 0,
  'a subject in a token without the authenticated role counts as a visitor');

reset role;
select tests.login('bob');
set role authenticated;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 0, 'another member cannot see a draft');

reset role;
select tests.login('rita');
set role authenticated;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 0, 'a reviewer cannot see a draft that was not submitted');

-- =============================================================================================================
-- Rule 4: nothing is published without an approved review of the current version
-- =============================================================================================================
reset role;
select tests.login('alice');
set role authenticated;
select tests.fails(format($$update public.listings set status = 'published' where id = %L$$, tests.id('draft')),
  'owner cannot publish directly');
select tests.fails(format($$update public.listings set status = 'in_review' where id = %L$$, tests.id('draft')),
  'owner cannot skip the queue by setting in_review');
select tests.fails($$insert into public.listing_staff (subject, role) values ('alice', 'admin')$$, 'member cannot make themselves staff');
select tests.fails($$insert into public.listing_reviews (listing_id, revision, submitted_by, status, decided_by, decided_at)
  select id, revision, 'alice', 'approved', 'bob', now() from public.listings limit 1$$, 'member cannot write a review row');
select tests.set_id('review1', public.submit_listing_for_review(tests.id('draft')));
select tests.ok((select status from public.listings where id = tests.id('draft')) = 'in_review', 'owner submits a draft for review');
select tests.ok(tests.count('select 1 from public.listing_reviews where status = ''pending''') = 1, 'owner sees the review of their listing');
select tests.fails(format($$update public.listings set title = 'Changed while in review' where id = %L$$, tests.id('draft')),
  'owner cannot edit while in review');
update public.listing_franchise set brand_name = 'Changed' where listing_id = tests.id('draft');
select tests.ok((select brand_name from public.listing_franchise where listing_id = tests.id('draft')) = 'Example Brand',
  'owner cannot edit details while in review');
select tests.fails(format($$select public.decide_listing_review(%L, 'approved')$$, tests.id('review1')),
  'owner cannot approve their own listing');

reset role;
select tests.login('rita');
set role authenticated;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 0,
  'an unassigned reviewer cannot see a listing in review');
select tests.ok(tests.count('select 1 from public.listing_review_queue') = 0, 'an unassigned reviewer has an empty queue');
select tests.fails(format($$select public.decide_listing_review(%L, 'approved')$$, tests.id('review1')),
  'an unassigned reviewer cannot decide');
select tests.fails(format($$select public.assign_listing_review(%L, 'rita')$$, tests.id('review1')),
  'a reviewer cannot assign reviews');

reset role;
select tests.login('adam');
set role authenticated;
select tests.ok(tests.count('select 1 from public.listing_review_queue') = 1, 'admin sees the review queue');
select tests.ok(tests.count(format('select 1 from public.listing_franchise where listing_id = %L', tests.id('draft'))) = 1,
  'admin sees the details of a listing in review');
select tests.fails(format($$select public.assign_listing_review(%L, 'alice')$$, tests.id('review1')),
  'only active staff can be assigned');
select public.assign_listing_review(tests.id('review1'), 'rita');

reset role;
select tests.login('rita');
set role authenticated;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 1, 'assigned reviewer sees the listing');
select tests.ok(tests.count(format($$select 1 from storage.objects where name like %L$$, tests.id('draft') || '/%')) = 1,
  'assigned reviewer can open its photos');
update public.listings set status = 'published' where id = tests.id('draft');
select tests.ok((select status from public.listings where id = tests.id('draft')) = 'in_review',
  'reviewer cannot publish by editing the listing');
select tests.fails(format($$select public.decide_listing_review(%L, 'changes_requested', '')$$, tests.id('review1')),
  'asking for changes needs a note');

reset role;
select tests.fails(format($$update public.listings set status = 'published' where id = %L$$, tests.id('draft')),
  'even the database owner cannot publish without an approved review');

select tests.login('ruth');
set role authenticated;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 0,
  'a different reviewer still cannot see it');

reset role;
select tests.login('rita');
set role authenticated;
select public.decide_listing_review(tests.id('review1'), 'approved', 'Details match the brochure');
select tests.fails(format($$select public.decide_listing_review(%L, 'approved')$$, tests.id('review1')),
  'a decided review cannot be decided again');

-- =============================================================================================================
-- Rule 1: anyone reads published listings
-- =============================================================================================================
reset role;
select tests.logout();
set role anon;
select tests.ok((select status from public.listings where id = tests.id('draft')) = 'published', 'approved listing is published and visible to visitors');
select tests.ok((select published_at from public.listings where id = tests.id('draft')) is not null, 'published time is recorded');
select tests.ok(tests.count(format('select 1 from public.listing_franchise where listing_id = %L', tests.id('draft'))) = 1, 'visitor reads published details');
select tests.ok(tests.count(format('select 1 from public.listing_media where listing_id = %L', tests.id('draft'))) = 1, 'visitor reads published photo rows');
select tests.ok(tests.count(format($$select 1 from storage.objects where name like %L$$, tests.id('draft') || '/%')) = 1,
  'visitor can open published photo files (through signed URLs)');
select tests.fails($$select 1 from public.listing_reviews$$, 'visitor cannot read reviews');
select tests.fails($$select 1 from public.listing_review_queue$$, 'visitor cannot open the review queue');

-- Members-only visibility.
reset role;
select tests.login('alice');
set role authenticated;
update public.listings set status = 'draft' where id = tests.id('draft');
select tests.ok((select published_at from public.listings where id = tests.id('draft')) is not null, 'moving back to draft keeps the first published time');
update public.listings set visibility = 'members' where id = tests.id('draft');
select tests.set_id('review2', public.submit_listing_for_review(tests.id('draft')));
reset role;
select tests.login('adam');
set role authenticated;
select public.assign_listing_review(tests.id('review2'), 'ruth');
reset role;
select tests.login('ruth');
set role authenticated;
select public.decide_listing_review(tests.id('review2'), 'approved');
reset role;
select tests.logout();
set role anon;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 0, 'visitor cannot read a members-only listing');
reset role;
select tests.login('bob');
set role authenticated;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 1, 'signed-in member reads a members-only listing');

-- Edits after publishing go back through review.
reset role;
select tests.login('alice');
set role authenticated;
select tests.fails(format($$update public.listings set title = 'Edited while live' where id = %L$$, tests.id('draft')),
  'owner cannot edit a published listing in place');
update public.listings set status = 'paused' where id = tests.id('draft');
update public.listings set status = 'published' where id = tests.id('draft');
select tests.ok((select status from public.listings where id = tests.id('draft')) = 'published', 'owner pauses and resumes an approved listing');
update public.listings set status = 'draft' where id = tests.id('draft');
update public.listings set title = 'Edited kiosk franchise' where id = tests.id('draft');
select tests.fails(format($$update public.listings set status = 'paused' where id = %L$$, tests.id('draft')),
  'an edited draft cannot jump back to paused');
select tests.set_id('review3', public.submit_listing_for_review(tests.id('draft')));
select tests.fails(format($$update public.listings set status = 'published' where id = %L$$, tests.id('draft')),
  'an edited listing cannot be published on an older approval');
update public.listings set status = 'draft' where id = tests.id('draft');
select tests.ok((select status from public.listing_reviews where id = tests.id('review3')) = 'withdrawn', 'withdrawing from review closes the open review');

-- Paused and closed listings are hidden from visitors.
reset role;
select tests.logout();
set role anon;
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('draft'))) = 0, 'visitor cannot see a listing that is not published');

-- =============================================================================================================
-- Rule 5: nothing is deleted
-- =============================================================================================================
reset role;
select tests.login('alice');
set role authenticated;
select tests.fails(format($$delete from public.listings where id = %L$$, tests.id('draft')) || ' returning 1',
  'owner cannot delete a listing');
update public.listings set status = 'closed' where id = tests.id('draft');
select tests.ok((select closed_at from public.listings where id = tests.id('draft')) is not null, 'owner closes a listing instead');
reset role;
select tests.fails(format($$delete from public.listings where id = %L$$, tests.id('draft')), 'database owner cannot delete a listing either');
select tests.fails($$delete from public.listing_reviews$$, 'reviews cannot be deleted');

-- Nobody reviews their own listing.
select tests.login('rita');
set role authenticated;
with x as (
  insert into public.listings (listing_type, title, category) values ('service_package', 'Rita bookkeeping package', 'bookkeeping')
  returning id)
select tests.set_id('own', id) from x;
select tests.set_id('review4', public.submit_listing_for_review(tests.id('own')));
reset role;
select tests.login('adam');
set role authenticated;
select tests.fails(format($$select public.assign_listing_review(%L, 'rita')$$, tests.id('review4')), 'a reviewer cannot be assigned their own listing');

select public.assign_listing_review(tests.id('review4'), 'ruth');
reset role;
select tests.login('ruth');
set role authenticated;
select public.decide_listing_review(tests.id('review4'), 'changes_requested', 'Please add the price and what is included');
select tests.ok(tests.count(format('select 1 from public.listings where id = %L', tests.id('own'))) = 0,
  'the reviewer stops seeing the listing once it is back in draft');
reset role;
select tests.login('rita');
set role authenticated;
select tests.ok((select status from public.listings where id = tests.id('own')) = 'draft', 'asking for changes sends the listing back to draft');
select tests.ok((select decision_note from public.listing_reviews where id = tests.id('review4')) like 'Please add%',
  'owner reads the reviewer''s note');
insert into public.listing_service_package (listing_id, service_kind, scope_summary, price_centavos)
values (tests.id('own'), 'Bookkeeping', 'Monthly books for one small business', 350000);
select tests.ok(tests.count(format('select 1 from public.listing_service_package where listing_id = %L', tests.id('own'))) = 1,
  'owner adds the requested details to the draft');

-- =============================================================================================================
-- Structure: every new table has row level security, and the photo bucket is private
-- =============================================================================================================
reset role;
select tests.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'listing%' and not c.relrowsecurity
), 'every listings table has row level security on');
select tests.ok((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'listing%') = 11, 'eleven listings tables exist');
select tests.ok((select not public from storage.buckets where id = 'listing-media'), 'the photo bucket is private');
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and table_name like 'listing%' and grantee = 'anon' and privilege_type <> 'SELECT'
), 'visitors have read-only grants');

select 'All listings RLS tests passed' as result;
rollback;
