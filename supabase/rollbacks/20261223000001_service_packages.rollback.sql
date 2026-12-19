-- Rolls back 20261223000001_service_packages.sql. Only while no real consults exist: it removes the consult tables.
-- The new columns on listing_service_package are dropped too, which empties what professionals typed into them.
-- With real data, do not roll back: hide the service pages instead (remove services.js from the bundle).

begin;

do $$
begin
  if exists (select 1 from public.service_consults) then
    raise exception 'public.service_consults has rows. Do not roll back; turn the pages off instead.';
  end if;
end;
$$;

drop view if exists public.service_consult_inbox;
drop view if exists public.my_service_consults;
drop table if exists public.service_consult_messages cascade;
drop table if exists public.service_consults cascade;
drop trigger if exists listing_reviews_service_package on public.listing_reviews;
drop trigger if exists listing_service_package_sync on public.listing_service_package;
alter table public.listing_service_package
  drop constraint if exists listing_service_package_deliverables_shape,
  drop constraint if exists listing_service_package_price_range,
  drop constraint if exists listing_service_package_timeline_range,
  drop column if exists service_category,
  drop column if exists needs,
  drop column if exists exclusions,
  drop column if exists price_min_centavos,
  drop column if exists price_max_centavos,
  drop column if exists timeline_min_days,
  drop column if exists timeline_max_days,
  drop column if exists client_provides,
  drop column if exists areas_psgc,
  drop column if exists nationwide,
  drop column if exists free_consult;
drop function if exists nd_private.service_consult_messages_guard();
drop function if exists nd_private.consult_side(uuid);
drop function if exists nd_private.service_consults_guard();
drop function if exists nd_private.service_review_guard();
drop function if exists nd_private.service_package_missing(uuid);
drop function if exists nd_private.service_package_sync();
drop function if exists nd_private.service_overpromise(text);
drop function if exists nd_private.valid_short_list(text[], int, int);
drop function if exists nd_private.valid_service_needs(text[]);

commit;
