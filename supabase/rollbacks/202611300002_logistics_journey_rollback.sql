begin;
drop policy if exists logistics_proofs_select on public.shipment_proof_events;
drop policy if exists logistics_legs_select on public.shipment_leg_assignments;
drop policy if exists logistics_public_select on public.logistics_public_profiles;
drop policy if exists logistics_reviews_select on public.logistics_application_reviews;
drop policy if exists logistics_coverage_select on public.logistics_coverage_status;
drop policy if exists logistics_drafts_select on public.logistics_application_drafts;
drop table if exists public.shipment_proof_events;
drop table if exists public.shipment_leg_assignments;
drop table if exists public.logistics_public_profiles;
drop table if exists public.logistics_application_reviews;
drop table if exists public.logistics_coverage_status;
drop table if exists public.logistics_application_drafts;
alter table public.logistics_capabilities
  drop column if exists current_availability,
  drop column if exists hub_transfer_requirements,
  drop column if exists brand_delivery_requirements,
  drop column if exists incident_contact,
  drop column if exists integration_capability,
  drop column if exists representative_role;
commit;
