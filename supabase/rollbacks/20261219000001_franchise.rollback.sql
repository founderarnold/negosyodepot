-- Rolls back 20261219000001_franchise.sql. Only while no real leads exist: it removes the leads tables.
-- The disclosure columns on listing_franchise are dropped too, which empties what franchisors typed into them.
-- With real data, do not roll back: hide the franchise pages instead (remove franchise.js from the bundle).

begin;

do $$
begin
  if exists (select 1 from public.franchise_leads) then
    raise exception 'public.franchise_leads has rows. Do not roll back; turn the pages off instead.';
  end if;
end;
$$;

drop view if exists public.franchise_pipeline;
drop view if exists public.my_franchise_inquiries;
drop table if exists public.franchise_lead_events, public.franchise_leads cascade;
drop trigger if exists listing_reviews_franchise_disclosure on public.listing_reviews;
alter table public.listing_franchise
  drop constraint if exists listing_franchise_tiers_shape,
  drop constraint if exists listing_franchise_working_capital_order,
  drop column if exists working_capital_min_centavos,
  drop column if exists working_capital_max_centavos,
  drop column if exists royalty_note,
  drop column if exists marketing_fee_note,
  drop column if exists renewal_note,
  drop column if exists required_suppliers,
  drop column if exists training_note,
  drop column if exists outlets_closed;
drop function if exists nd_private.franchise_review_guard();
drop function if exists nd_private.franchise_disclosure_missing(uuid);
drop function if exists nd_private.valid_franchise_tiers(jsonb);
drop function if exists nd_private.franchise_leads_guard();
drop function if exists nd_private.franchise_lead_first_event();
drop function if exists nd_private.lead_owner_note(uuid);
drop function if exists nd_private.is_lead_owner(uuid);
drop function if exists nd_private.can_see_lead(uuid);

commit;
