-- Rolls back 20261218000001_listings.sql. Only for a database with no real listings yet:
-- it removes the listings tables and everything in them. Stop if public.listings has real rows; pause the feature instead.
-- Files in the listing-media bucket must be emptied in the dashboard first (the bucket is dropped only if empty).

begin;

do $$
begin
  if exists (select 1 from public.listings) then
    raise exception 'public.listings has rows. Do not roll back; turn the feature off instead.';
  end if;
end;
$$;

drop policy if exists "listing media: read when the listing is readable" on storage.objects;
drop policy if exists "listing media: owner uploads to a draft" on storage.objects;
drop policy if exists "listing media: owner replaces in a draft" on storage.objects;
delete from storage.buckets where id = 'listing-media' and not exists (select 1 from storage.objects where bucket_id = 'listing-media');

drop view if exists public.listing_review_queue;
drop function if exists public.submit_listing_for_review(uuid);
drop function if exists public.assign_listing_review(uuid, text);
drop function if exists public.decide_listing_review(uuid, text, text);

drop table if exists public.listing_franchise, public.listing_business_package, public.listing_business_for_sale,
  public.listing_pasalo, public.listing_supplier_capability, public.listing_service_package,
  public.listing_buying_requirement, public.listing_media, public.listing_reviews cascade;
drop table if exists public.listings cascade;
drop table if exists public.listing_staff cascade;
drop schema if exists nd_private cascade;

commit;
