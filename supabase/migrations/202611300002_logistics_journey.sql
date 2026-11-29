-- Prompt 10: additive Logistics and Mobility Force journey. Staging only.

alter table public.logistics_capabilities
  add column representative_role text,
  add column integration_capability text,
  add column incident_contact text,
  add column brand_delivery_requirements jsonb not null default '{}'::jsonb check (jsonb_typeof(brand_delivery_requirements)='object'),
  add column hub_transfer_requirements jsonb not null default '{}'::jsonb check (jsonb_typeof(hub_transfer_requirements)='object'),
  add column current_availability text not null default 'not_confirmed' check (current_availability in ('not_confirmed','available','limited','unavailable'));

create table public.logistics_application_drafts (
  application_id uuid primary key references public.fulfillment_applications(id) on delete restrict,
  current_step smallint not null default 1 check (current_step between 1 and 6),
  draft_version integer not null default 1 check (draft_version > 0),
  last_saved_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create trigger logistics_drafts_updated before update on public.logistics_application_drafts for each row execute function public.set_updated_at();

create table public.logistics_coverage_status (
  id uuid primary key default gen_random_uuid(),
  service_area_id uuid not null references public.application_service_areas(id) on delete restrict,
  status text not null check (status in ('requested','reviewed','approved','temporarily_unavailable','suspended','expired')),
  actor_user_id uuid references auth.users(id) on delete restrict,
  reason_code text,
  effective_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at is null or expires_at > effective_at)
);
create index logistics_coverage_status_idx on public.logistics_coverage_status(service_area_id,created_at desc);

create table public.logistics_application_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.fulfillment_applications(id) on delete restrict,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  decision text not null check (decision in ('under_review','more_information_required','approved_for_pilot','accredited','suspended','expired','rejected')),
  reason_code text not null, applicant_note text not null, private_review_note text,
  evidence_reviewed boolean not null default false,
  correlation_id uuid not null default gen_random_uuid(), created_at timestamptz not null default now()
);
create index logistics_reviews_idx on public.logistics_application_reviews(application_id,created_at desc);

create table public.logistics_public_profiles (
  application_id uuid primary key references public.fulfillment_applications(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  public_slug text not null unique, display_name text not null,
  organization_type text not null, service_modes text[] not null default '{}', vehicle_vessel_classes text[] not null default '{}',
  coverage_summary jsonb not null default '[]'::jsonb check (jsonb_typeof(coverage_summary)='array'),
  operating_schedule_summary jsonb not null default '{}'::jsonb check (jsonb_typeof(operating_schedule_summary)='object'),
  lead_time_bands text, tracking_capability text, proof_of_delivery text, temperature_control boolean not null default false,
  prohibited_goods text, rate_disclosure text not null,
  current_availability text not null default 'available' check (current_availability in ('available','limited','temporarily_unavailable','suspended','expired')),
  published boolean not null default false, published_at timestamptz, updated_at timestamptz not null default now(),
  check (published=false or published_at is not null)
);
create trigger logistics_public_profiles_updated before update on public.logistics_public_profiles for each row execute function public.set_updated_at();

create table public.shipment_leg_assignments (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  logistics_application_id uuid not null references public.fulfillment_applications(id) on delete restrict,
  logistics_organization_id uuid not null references public.organizations(id) on delete restrict,
  assignee_user_id uuid not null references auth.users(id) on delete restrict,
  leg_sequence integer not null check (leg_sequence > 0),
  leg_type text not null check (leg_type in ('pickup','linehaul','transfer','last_mile','return')),
  origin_area text not null, destination_area text not null,
  pickup_window_start timestamptz, pickup_window_end timestamptz,
  package_summary text, handling_requirements text,
  status text not null default 'assigned' check (status in ('assigned','accepted','declined','ready','picked_up','in_transit','handed_off','delivered','exception','returned','cancelled')),
  assigned_by uuid not null references auth.users(id) on delete restrict,
  assigned_at timestamptz not null default now(), accepted_at timestamptz, completed_at timestamptz, updated_at timestamptz not null default now(),
  unique (shipment_id,leg_sequence), check (pickup_window_end is null or pickup_window_start is null or pickup_window_end>pickup_window_start)
);
create trigger shipment_leg_assignments_updated before update on public.shipment_leg_assignments for each row execute function public.set_updated_at();
create index shipment_leg_assignee_idx on public.shipment_leg_assignments(assignee_user_id,status,assigned_at desc);

create table public.shipment_proof_events (
  id uuid primary key default gen_random_uuid(),
  shipment_leg_id uuid not null references public.shipment_leg_assignments(id) on delete restrict,
  event_type text not null check (event_type in ('accepted','pickup','waybill_checked','shipping_list_checked','handoff','proof_of_delivery','exception','return')),
  event_id text not null unique,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  safe_summary text, proof_reference text, discrepancy_code text,
  occurred_at timestamptz not null, created_at timestamptz not null default now()
);
create index shipment_proof_leg_idx on public.shipment_proof_events(shipment_leg_id,occurred_at);

alter table public.logistics_application_drafts enable row level security;
alter table public.logistics_coverage_status enable row level security;
alter table public.logistics_application_reviews enable row level security;
alter table public.logistics_public_profiles enable row level security;
alter table public.shipment_leg_assignments enable row level security;
alter table public.shipment_proof_events enable row level security;

create policy logistics_drafts_select on public.logistics_application_drafts for select to authenticated using (public.can_access_fulfillment_application(application_id));
create policy logistics_coverage_select on public.logistics_coverage_status for select to authenticated using (exists(select 1 from public.application_service_areas a where a.id=service_area_id and public.can_access_fulfillment_application(a.application_id)));
create policy logistics_reviews_select on public.logistics_application_reviews for select to authenticated using (public.can_access_fulfillment_application(application_id) or reviewer_user_id=auth.uid());
create policy logistics_public_select on public.logistics_public_profiles for select to anon,authenticated using (published=true and current_availability not in ('suspended','expired'));
create policy logistics_legs_select on public.shipment_leg_assignments for select to authenticated using (assignee_user_id=auth.uid() or public.is_organization_member(logistics_organization_id,array['owner','administrator','editor','viewer']::public.organization_member_role[]));
create policy logistics_proofs_select on public.shipment_proof_events for select to authenticated using (exists(select 1 from public.shipment_leg_assignments l where l.id=shipment_leg_id and (l.assignee_user_id=auth.uid() or public.is_organization_member(l.logistics_organization_id,array['owner','administrator','editor','viewer']::public.organization_member_role[]))));

revoke all on public.logistics_application_drafts,public.logistics_coverage_status,public.logistics_application_reviews,public.logistics_public_profiles,public.shipment_leg_assignments,public.shipment_proof_events from public,anon,authenticated;
grant select on public.logistics_application_drafts,public.logistics_coverage_status,public.logistics_application_reviews,public.shipment_leg_assignments,public.shipment_proof_events to authenticated;
grant select on public.logistics_public_profiles to anon,authenticated;

comment on table public.logistics_public_profiles is 'Reviewed public-safe B2B logistics capacity. Excludes permits, integration details, incident contacts, evidence, and private operational requirements.';
comment on table public.shipment_leg_assignments is 'Role-scoped B2B shipment legs; ordinary MarketplacePH rider booking remains outside NegosyoDepot.';
