-- Prompt 9: additive Micro-Fulfillment Hub Operator journey. Staging only.

alter table public.hub_facilities
  add column receiving_process text,
  add column quality_checks text,
  add column pick_pack_process text,
  add column dispatch_process text,
  add column returns_process text,
  add column escalation_contact text;

create table public.hub_operator_application_drafts (
  application_id uuid primary key references public.fulfillment_applications(id) on delete restrict,
  current_step smallint not null default 1 check (current_step between 1 and 6),
  draft_version integer not null default 1 check (draft_version > 0),
  last_saved_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger hub_operator_drafts_set_updated_at before update on public.hub_operator_application_drafts
  for each row execute function public.set_updated_at();

create table public.hub_coverage_status (
  id uuid primary key default gen_random_uuid(),
  service_area_id uuid not null references public.application_service_areas(id) on delete restrict,
  status text not null default 'requested' check (status in ('requested','reviewed','approved','temporarily_unavailable','suspended','expired')),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reason_code text,
  effective_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (service_area_id, status, created_at),
  check (expires_at is null or effective_at is null or expires_at > effective_at)
);
create index hub_coverage_status_area_idx on public.hub_coverage_status(service_area_id, created_at desc);

create table public.hub_application_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.fulfillment_applications(id) on delete restrict,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  decision text not null check (decision in ('under_review','more_information_required','approved_for_pilot','accredited','suspended','expired','rejected')),
  reason_code text not null,
  applicant_note text,
  private_review_note text,
  evidence_reviewed boolean not null default false,
  correlation_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);
create index hub_application_reviews_app_idx on public.hub_application_reviews(application_id, created_at desc);

create table public.hub_public_capability_profiles (
  application_id uuid primary key references public.fulfillment_applications(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  public_slug text not null unique,
  display_name text not null,
  public_location text not null,
  coverage_summary jsonb not null default '[]'::jsonb check (jsonb_typeof(coverage_summary) = 'array'),
  hours_summary jsonb not null default '{}'::jsonb check (jsonb_typeof(hours_summary) = 'object'),
  storage_types text[] not null default '{}',
  equipment_summary text[] not null default '{}',
  services text[] not null default '{}',
  safety_summary text,
  exclusions text,
  current_availability text not null default 'available' check (current_availability in ('available','limited','temporarily_unavailable','suspended','expired')),
  published boolean not null default false,
  published_at timestamptz,
  updated_at timestamptz not null default now(),
  check (published = false or published_at is not null)
);
create trigger hub_public_profiles_set_updated_at before update on public.hub_public_capability_profiles
  for each row execute function public.set_updated_at();

alter table public.hub_display_requests
  add column request_direction text not null default 'brand_to_hub' check (request_direction in ('brand_to_hub','hub_to_brand')),
  add column intended_use text check (intended_use is null or intended_use in ('display_shelf','showroom','fulfillment_stock')),
  add column display_storage_capacity text,
  add column requested_start_date date,
  add column requested_end_date date,
  add column proposed_terms text,
  add column brand_responded_by uuid references auth.users(id) on delete restrict,
  add column brand_responded_at timestamptz,
  add constraint hub_display_request_dates_check check (requested_end_date is null or requested_start_date is null or requested_end_date >= requested_start_date);

alter table public.hub_operator_application_drafts enable row level security;
alter table public.hub_coverage_status enable row level security;
alter table public.hub_application_reviews enable row level security;
alter table public.hub_public_capability_profiles enable row level security;

create policy hub_operator_drafts_select on public.hub_operator_application_drafts for select to authenticated
  using (public.can_access_fulfillment_application(application_id));
create policy hub_coverage_status_select on public.hub_coverage_status for select to authenticated
  using (exists (select 1 from public.application_service_areas a where a.id = service_area_id and public.can_access_fulfillment_application(a.application_id)));
create policy hub_reviews_select on public.hub_application_reviews for select to authenticated
  using (public.can_access_fulfillment_application(application_id) or reviewer_user_id = auth.uid());
create policy hub_public_profiles_anon_select on public.hub_public_capability_profiles for select to anon, authenticated
  using (published = true and current_availability not in ('suspended','expired'));

revoke all on public.hub_operator_application_drafts, public.hub_coverage_status, public.hub_application_reviews, public.hub_public_capability_profiles from public, anon, authenticated;
grant select on public.hub_operator_application_drafts, public.hub_coverage_status, public.hub_application_reviews to authenticated;
grant select on public.hub_public_capability_profiles to anon, authenticated;

-- Product request mutations remain server-orchestrated. Existing applicant-scoped
-- facility, area and evidence grants are preserved for backward compatibility.
revoke insert, update, delete on public.hub_display_requests from authenticated;

comment on table public.hub_public_capability_profiles is 'Reviewed public-safe hub profile. Never contains private address, evidence paths, sensitive capacity bands, staffing, or escalation contacts.';
comment on table public.hub_coverage_status is 'Append-only coverage lifecycle events; requested areas are never treated as approved by selection alone.';
