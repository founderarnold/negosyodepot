-- Rolls back 20261220000001_business_sale.sql. Only while no deal rooms exist: it removes the deal room tables.
-- The reason_category column on listing_business_for_sale is dropped too.
-- With real data, do not roll back: hide the pages instead (remove sale.js from the bundle).

begin;

do $$
begin
  if to_regclass('public.deal_rooms') is not null and exists (select 1 from public.deal_rooms) then
    raise exception 'public.deal_rooms has rows. Do not roll back; turn the pages off instead.';
  end if;
end;
$$;

drop view if exists public.my_deal_rooms;
drop function if exists public.request_deal_room(uuid, text, text, text, text);
drop function if exists public.decide_deal_room(uuid, text, text);
drop table if exists public.deal_room_events, public.deal_rooms, public.deal_nda_terms cascade;
drop trigger if exists listing_reviews_sale_teaser on public.listing_reviews;
drop trigger if exists listings_sale_anonymous on public.listings;
alter table public.listing_business_for_sale drop column if exists reason_category;
drop function if exists nd_private.deal_listing(uuid);
drop function if exists nd_private.deal_side(uuid, boolean);
drop function if exists nd_private.log_deal_event(uuid, text, text, text);
drop function if exists nd_private.deal_no_direct_change();
drop function if exists nd_private.nda_terms_guard();
drop function if exists nd_private.sale_review_guard();
drop function if exists nd_private.sale_teaser_missing(uuid);
drop function if exists nd_private.sale_listing_anonymous();

commit;
