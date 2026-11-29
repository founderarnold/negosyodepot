-- Prompt 8: additive MSME brand-owner workflow. Isolated staging only.
-- MarketplacePH remains authoritative for catalog, price, images, publication and sellable stock.

alter table public.brand_capabilities
  add column target_order_volume_band text,
  add column shelf_life_considerations text,
  add column regulated_product_considerations text,
  add column readiness_evidence_summary text;

create table public.brand_owner_application_drafts (
  application_id uuid primary key references public.fulfillment_applications(id) on delete restrict,
  current_step smallint not null default 1 check (current_step between 1 and 5),
  draft_version integer not null default 1 check (draft_version > 0),
  last_saved_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger brand_owner_drafts_set_updated_at before update on public.brand_owner_application_drafts
  for each row execute function public.set_updated_at();

alter table public.hub_display_requests drop constraint hub_display_requests_status_check;
alter table public.hub_display_requests add constraint hub_display_requests_status_check
  check (status in ('requested','under_review','accepted','rejected','countered','clarification_requested','withdrawn','expired'));
alter table public.hub_display_requests
  add column sku_link_id uuid references public.marketplace_sku_links(id) on delete restrict,
  add column source_catalog_version bigint check (source_catalog_version is null or source_catalog_version > 0),
  add column source_price_version bigint check (source_price_version is null or source_price_version > 0),
  add column source_inventory_version bigint check (source_inventory_version is null or source_inventory_version > 0),
  add column price_snapshot_minor bigint check (price_snapshot_minor is null or price_snapshot_minor >= 0),
  add column currency char(3) not null default 'PHP' check (currency = 'PHP'),
  add column packaging_storage_requirements text,
  add column proposed_fee_summary jsonb not null default '{}'::jsonb check (jsonb_typeof(proposed_fee_summary) = 'object'),
  add column response_note text,
  add column responded_by uuid references auth.users(id) on delete restrict,
  add column responded_at timestamptz,
  add column idempotency_key text unique;

create unique index hub_display_requests_sku_destination_unique
  on public.hub_display_requests(transaction_id, sku_link_id, hub_location_id)
  where transaction_id is not null and sku_link_id is not null and status not in ('withdrawn','expired','rejected');

alter table public.brand_owner_application_drafts enable row level security;
create policy brand_owner_drafts_authorized_select on public.brand_owner_application_drafts for select to authenticated
  using (public.can_access_fulfillment_application(application_id));
revoke all on public.brand_owner_application_drafts from public, anon, authenticated;
grant select on public.brand_owner_application_drafts to authenticated;

-- All mutations are orchestrated by authenticated NegosyoDepot server routes.
revoke insert, update on public.hub_display_requests from authenticated;

comment on table public.brand_owner_application_drafts is 'Progress pointer only; brand application fields remain normalized in capability and service-area tables.';
comment on column public.hub_display_requests.proposed_fee_summary is 'Non-binding proposed fee summary; accepted transaction lines remain the fee record.';
