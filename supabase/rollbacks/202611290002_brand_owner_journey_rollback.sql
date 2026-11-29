begin;
drop index if exists public.hub_display_requests_sku_destination_unique;
alter table public.hub_display_requests
  drop column if exists idempotency_key,
  drop column if exists responded_at,
  drop column if exists responded_by,
  drop column if exists response_note,
  drop column if exists proposed_fee_summary,
  drop column if exists packaging_storage_requirements,
  drop column if exists currency,
  drop column if exists price_snapshot_minor,
  drop column if exists source_inventory_version,
  drop column if exists source_price_version,
  drop column if exists source_catalog_version,
  drop column if exists sku_link_id;
alter table public.hub_display_requests drop constraint if exists hub_display_requests_status_check;
alter table public.hub_display_requests add constraint hub_display_requests_status_check
  check (status in ('requested','under_review','accepted','rejected','withdrawn','expired'));
drop table if exists public.brand_owner_application_drafts;
alter table public.brand_capabilities
  drop column if exists readiness_evidence_summary,
  drop column if exists regulated_product_considerations,
  drop column if exists shelf_life_considerations,
  drop column if exists target_order_volume_band;
grant insert on public.hub_display_requests to authenticated;
commit;
