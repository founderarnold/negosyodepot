-- Rolls back 20261221000001_supplier_profile.sql. Only while no real requests exist: it removes the requests table.
-- The new columns on listing_supplier_capability are dropped too, which empties what suppliers typed into them.
-- With real data, do not roll back: hide the supplier pages instead (remove supplier.js from the bundle).

begin;

do $$
begin
  if exists (select 1 from public.supplier_requests) then
    raise exception 'public.supplier_requests has rows. Do not roll back; turn the pages off instead.';
  end if;
end;
$$;

drop view if exists public.supplier_request_inbox;
drop view if exists public.my_supplier_requests;
drop table if exists public.supplier_requests cascade;
drop trigger if exists listing_reviews_supplier_profile on public.listing_reviews;
drop trigger if exists listing_supplier_capability_samples on public.listing_supplier_capability;
alter table public.listing_supplier_capability
  drop constraint if exists listing_supplier_capability_tiers_shape,
  drop column if exists capacity_band,
  drop column if exists capacity_unit,
  drop column if exists delivery_psgc,
  drop column if exists delivery_nationwide,
  drop column if exists certifications,
  drop column if exists sample_policy,
  drop column if exists sample_note,
  drop column if exists marketplaceph_url;
drop function if exists nd_private.request_side(uuid);
drop function if exists nd_private.supplier_requests_guard();
drop function if exists nd_private.supplier_review_guard();
drop function if exists nd_private.supplier_profile_missing(uuid);
drop function if exists nd_private.supplier_samples_sync();
drop function if exists nd_private.valid_psgc_list(text[]);
drop function if exists nd_private.valid_supplier_certifications(jsonb);
drop function if exists nd_private.valid_supplier_tiers(jsonb);

commit;
