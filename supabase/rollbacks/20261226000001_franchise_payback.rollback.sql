-- Rolls back 20261226000001_franchise_payback.sql: removes the payback range franchisors typed.
-- With real listings, prefer leaving the columns in place; the pages work without them.
begin;
alter table public.listing_franchise
  drop constraint if exists listing_franchise_payback_order,
  drop column if exists payback_months_min,
  drop column if exists payback_months_max,
  drop column if exists payback_note;
commit;
