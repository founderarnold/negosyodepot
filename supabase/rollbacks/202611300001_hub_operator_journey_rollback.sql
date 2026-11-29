begin;

drop policy if exists hub_public_profiles_anon_select on public.hub_public_capability_profiles;
drop policy if exists hub_reviews_select on public.hub_application_reviews;
drop policy if exists hub_coverage_status_select on public.hub_coverage_status;
drop policy if exists hub_operator_drafts_select on public.hub_operator_application_drafts;
drop table if exists public.hub_public_capability_profiles;
drop table if exists public.hub_application_reviews;
drop table if exists public.hub_coverage_status;
drop table if exists public.hub_operator_application_drafts;

alter table public.hub_display_requests
  drop constraint if exists hub_display_request_dates_check,
  drop column if exists brand_responded_at,
  drop column if exists brand_responded_by,
  drop column if exists proposed_terms,
  drop column if exists requested_end_date,
  drop column if exists requested_start_date,
  drop column if exists display_storage_capacity,
  drop column if exists intended_use,
  drop column if exists request_direction;

alter table public.hub_facilities
  drop column if exists escalation_contact,
  drop column if exists returns_process,
  drop column if exists dispatch_process,
  drop column if exists pick_pack_process,
  drop column if exists quality_checks,
  drop column if exists receiving_process;

grant insert, update on public.hub_display_requests to authenticated;

commit;
