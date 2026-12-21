-- Payback range on the franchise disclosure card (Step 13: budget-first wizard).
-- The wizard shows each matching franchise's total investment and the payback range the franchisor gives here,
-- word for word, marked as the franchisor's own estimate. Optional: an empty payback never blocks review.
-- Adds three nullable columns to listing_franchise; changes nothing that exists. Row level security on
-- listing_franchise (20261218000001_listings.sql) already covers them: only the owner writes, the public reads
-- published listings.
-- Rollback: supabase/rollbacks/20261226000001_franchise_payback.rollback.sql

alter table public.listing_franchise
  add column if not exists payback_months_min integer check (payback_months_min between 1 and 240),
  add column if not exists payback_months_max integer check (payback_months_max between 1 and 240),
  -- How the franchisor worked it out ("At 80 cups a day, after rent and staff").
  add column if not exists payback_note text check (char_length(payback_note) <= 500);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'listing_franchise_payback_order') then
    alter table public.listing_franchise add constraint listing_franchise_payback_order check (
      payback_months_min is null or payback_months_max is null or payback_months_min <= payback_months_max);
  end if;
end;
$$;

comment on column public.listing_franchise.payback_months_min is 'Franchisor''s own estimate, shortest payback in months. Shown as their estimate, never as a promise.';
comment on column public.listing_franchise.payback_months_max is 'Franchisor''s own estimate, longest payback in months.';
