-- Prompt 12: business acquisition journeys. Additive and staging/local only.
create table public.business_acquisition_listings (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  organization_id uuid references public.organizations(id) on delete restrict,
  listing_type text not null check (listing_type in ('operating_business_sale','asset_sale','share_sale','pasalo_business_assumption')),
  title text not null check (char_length(title) between 8 and 160),
  summary text not null check (char_length(summary) between 20 and 1200),
  industry text not null,
  seller_authority_category text not null check (seller_authority_category in ('owner','authorized_representative','court_or_estate_representative','other_documented_authority')),
  location_level text not null check (location_level in ('city_municipality','province','region','multiple_regions','national')),
  location_name text not null,
  reason_category text not null check (reason_category in ('retirement','relocation','health_or_family','career_change','partnership_change','capital_constraint','strategic_exit','lease_or_site_change','other_private_reason')),
  assets_inclusions text[] not null default '{}',
  exclusions_summary text,
  obligations_summary text,
  asking_structure text not null check (asking_structure in ('fixed_asking','negotiable_asking','range','assumption_plus_cash','request_for_offer')),
  asking_min_minor bigint check (asking_min_minor is null or asking_min_minor >= 0),
  asking_max_minor bigint check (asking_max_minor is null or asking_max_minor >= 0),
  transition_support text,
  due_diligence_status text not null default 'not_started' check (due_diligence_status in ('not_started','seller_records_organized','selected_records_reviewed','buyer_review_in_progress','independent_review_completed')),
  authority_verification_status text not null default 'self_attested' check (authority_verification_status in ('self_attested','pending_review','reviewed','insufficient','expired')),
  moderation_status text not null default 'not_reviewed' check (moderation_status in ('not_reviewed','pending','approved','changes_required','rejected','suspended')),
  status text not null default 'draft' check (status in ('draft','submitted','under_review','changes_required','approved','published','paused','rejected','archived')),
  submitted_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (asking_min_minor is null or asking_max_minor is null or asking_min_minor <= asking_max_minor)
);

create table public.business_acquisition_public_profiles (
  listing_id uuid primary key references public.business_acquisition_listings(id) on delete restrict,
  public_slug text not null unique,
  listing_type text not null check (listing_type in ('operating_business_sale','asset_sale','share_sale','pasalo_business_assumption')),
  title text not null,
  summary text not null,
  industry text not null,
  location_level text not null,
  location_name text not null,
  reason_category text not null,
  assets_inclusions text[] not null default '{}',
  exclusions_summary text,
  obligations_disclosure text,
  asking_structure text not null,
  asking_min_minor bigint,
  asking_max_minor bigint,
  transition_support text,
  due_diligence_status text not null,
  authority_verification_status text not null,
  verification_disclosure text not null,
  published boolean not null default false,
  published_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.business_acquisition_review_assignments (
  listing_id uuid not null references public.business_acquisition_listings(id) on delete restrict,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  assigned_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'assigned' check (status in ('assigned','completed','revoked')),
  created_at timestamptz not null default now(),
  primary key(listing_id, reviewer_user_id)
);

create table public.business_acquisition_moderation_actions (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.business_acquisition_listings(id) on delete restrict,
  moderator_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('under_review','changes_required','approve','publish','pause','reject','archive')),
  reason_code text not null,
  seller_note text not null,
  private_note text,
  authority_evidence_reviewed boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.business_acquisition_status_history (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.business_acquisition_listings(id) on delete restrict,
  from_status text,
  to_status text not null,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  reason_code text,
  created_at timestamptz not null default now()
);

create table public.business_acquisition_inquiries (
  id uuid primary key default gen_random_uuid(),
  public_reference text not null unique default ('BAI-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  listing_id uuid not null references public.business_acquisition_listings(id) on delete restrict,
  buyer_user_id uuid not null references auth.users(id) on delete restrict,
  buyer_organization_id uuid references public.organizations(id) on delete restrict,
  intent_summary text not null check (char_length(intent_summary) between 20 and 1200),
  preferred_timeline text,
  readiness_category text not null check (readiness_category in ('exploring','preparing_advisers','funding_plan_in_progress','ready_for_initial_review')),
  status text not null default 'submitted' check (status in ('submitted','acknowledged','declined','closed','reported')),
  seller_response text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.business_acquisition_reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.business_acquisition_listings(id) on delete restrict,
  reporter_user_id uuid not null references auth.users(id) on delete restrict,
  reason_category text not null check (reason_category in ('suspected_fraud','false_or_misleading_information','authority_concern','privacy_or_sensitive_data','duplicate_or_unavailable','prohibited_content','other')),
  details text not null check (char_length(details) between 20 and 1200),
  status text not null default 'open' check (status in ('open','triaged','actioned','dismissed','closed')),
  assigned_to uuid references auth.users(id) on delete set null,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(listing_id, reporter_user_id, reason_category)
);

create table public.business_acquisition_private_documents (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.business_acquisition_listings(id) on delete restrict,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  document_category text not null,
  object_path text not null unique,
  original_filename text not null,
  sharing_state text not null default 'disabled_pending_legal_privacy_review' check (sharing_state='disabled_pending_legal_privacy_review'),
  created_at timestamptz not null default now()
);

create index business_acquisition_public_type_idx on public.business_acquisition_public_profiles(listing_type,published,industry);
create index business_acquisition_owner_idx on public.business_acquisition_listings(owner_user_id,status,updated_at desc);
create index business_acquisition_inquiry_listing_idx on public.business_acquisition_inquiries(listing_id,status,created_at desc);
create index business_acquisition_reports_status_idx on public.business_acquisition_reports(status,created_at desc);

create or replace function public.can_access_business_acquisition_listing(target_id uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.business_acquisition_listings l where l.id=target_id and (l.owner_user_id=auth.uid() or public.is_organization_member(l.organization_id,array['owner','administrator','editor']::public.organization_member_role[])))
 or exists(select 1 from public.business_acquisition_review_assignments a where a.listing_id=target_id and a.reviewer_user_id=auth.uid() and a.status='assigned');
$$;

create or replace function public.can_access_business_acquisition_inquiry(target_id uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.business_acquisition_inquiries i join public.business_acquisition_listings l on l.id=i.listing_id where i.id=target_id and (i.buyer_user_id=auth.uid() or l.owner_user_id=auth.uid() or public.is_organization_member(l.organization_id,array['owner','administrator','editor']::public.organization_member_role[])));
$$;

alter table public.business_acquisition_listings enable row level security;
alter table public.business_acquisition_public_profiles enable row level security;
alter table public.business_acquisition_review_assignments enable row level security;
alter table public.business_acquisition_moderation_actions enable row level security;
alter table public.business_acquisition_status_history enable row level security;
alter table public.business_acquisition_inquiries enable row level security;
alter table public.business_acquisition_reports enable row level security;
alter table public.business_acquisition_private_documents enable row level security;

create policy acquisition_listing_member_select on public.business_acquisition_listings for select to authenticated using(public.can_access_business_acquisition_listing(id));
create policy acquisition_public_anon_select on public.business_acquisition_public_profiles for select to anon using(published);
create policy acquisition_public_member_select on public.business_acquisition_public_profiles for select to authenticated using(published or public.can_access_business_acquisition_listing(listing_id));
create policy acquisition_assignments_reviewer_select on public.business_acquisition_review_assignments for select to authenticated using(reviewer_user_id=auth.uid());
create policy acquisition_actions_authorized_select on public.business_acquisition_moderation_actions for select to authenticated using(public.can_access_business_acquisition_listing(listing_id));
create policy acquisition_history_authorized_select on public.business_acquisition_status_history for select to authenticated using(public.can_access_business_acquisition_listing(listing_id));
create policy acquisition_inquiry_party_select on public.business_acquisition_inquiries for select to authenticated using(public.can_access_business_acquisition_inquiry(id));
create policy acquisition_reports_reporter_select on public.business_acquisition_reports for select to authenticated using(reporter_user_id=auth.uid() or assigned_to=auth.uid());
create policy acquisition_documents_authorized_select on public.business_acquisition_private_documents for select to authenticated using(public.can_access_business_acquisition_listing(listing_id));

revoke all on public.business_acquisition_listings,public.business_acquisition_public_profiles,public.business_acquisition_review_assignments,public.business_acquisition_moderation_actions,public.business_acquisition_status_history,public.business_acquisition_inquiries,public.business_acquisition_reports,public.business_acquisition_private_documents from public,anon,authenticated;
grant select on public.business_acquisition_public_profiles to anon,authenticated;
grant select on public.business_acquisition_listings,public.business_acquisition_review_assignments,public.business_acquisition_moderation_actions,public.business_acquisition_status_history,public.business_acquisition_inquiries,public.business_acquisition_reports to authenticated;
revoke execute on function public.can_access_business_acquisition_listing(uuid),public.can_access_business_acquisition_inquiry(uuid) from public,anon;
grant execute on function public.can_access_business_acquisition_listing(uuid),public.can_access_business_acquisition_inquiry(uuid) to authenticated;

comment on table public.business_acquisition_private_documents is 'Private sharing is deliberately disabled pending approved legal/privacy review, object-storage controls, retention rules and access auditing.';
comment on table public.business_acquisition_public_profiles is 'Sanitized reviewed projection; never store financial statements, contacts, credentials, employee data, landlord documents or government IDs.';
