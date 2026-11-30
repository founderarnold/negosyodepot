-- Prompt 11: organization capability directory. Additive and staging/local only.
alter table public.organizations drop constraint organizations_organization_type_check;
alter table public.organizations add constraint organizations_organization_type_check check (organization_type in ('business','brand','hub','logistics','supplier','professional_service','provider','other'));

alter table public.provider_capabilities
  add column profile_type text,
  add column capability_summary text,
  add column service_area_summary text,
  add column confidential_commercial_terms text;

alter table public.provider_capabilities add constraint provider_profile_type_check check (profile_type in (
  'supplier_wholesaler','distributor_dealer','toll_oem_manufacturer','packaging_provider',
  'equipment_provider','warehouse_fulfillment_provider','logistics_provider',
  'business_service_provider','professional_expert'
));

create table public.b2b_application_drafts (
  application_id uuid primary key references public.fulfillment_applications(id) on delete restrict,
  current_step integer not null default 1 check (current_step between 1 and 5),
  draft_version integer not null default 1 check (draft_version > 0),
  last_saved_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now()
);

create table public.b2b_capability_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.fulfillment_applications(id) on delete restrict,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  decision text not null check (decision in ('under_review','more_information_required','approved_for_pilot','accredited','suspended','expired','rejected')),
  reason_code text not null,
  applicant_note text not null,
  private_review_note text,
  evidence_reviewed boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.b2b_public_capability_profiles (
  application_id uuid primary key references public.fulfillment_applications(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  public_slug text not null unique,
  display_name text not null,
  profile_type text not null check (profile_type in (
    'supplier_wholesaler','distributor_dealer','toll_oem_manufacturer','packaging_provider',
    'equipment_provider','warehouse_fulfillment_provider','logistics_provider',
    'business_service_provider','professional_expert'
  )),
  capability_summary text not null,
  capability_types text[] not null default '{}',
  industries_served text[] not null default '{}',
  engagement_types text[] not null default '{}',
  service_area_summary text,
  moq_capacity_band text,
  lead_time_band text,
  credential_disclosure text not null default 'not_reviewed' check (credential_disclosure in ('not_reviewed','reviewed','verified','expired')),
  published boolean not null default false,
  published_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.b2b_marketplace_links (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.fulfillment_applications(id) on delete restrict,
  link_type text not null check (link_type in ('seller','store','product')),
  external_id text not null,
  external_url text,
  source_system text not null default 'marketplaceph' check (source_system = 'marketplaceph'),
  source_version text,
  publication_state text not null default 'unknown' check (publication_state in ('unknown','draft','published','unpublished','suspended','unavailable')),
  last_synced_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(application_id, link_type, external_id)
);

create table public.b2b_content_mappings (
  id uuid primary key default gen_random_uuid(),
  source_content_id text not null unique,
  source_kind text not null check (source_kind in ('supplier','service','fixture')),
  application_id uuid references public.fulfillment_applications(id) on delete restrict,
  mapping_status text not null default 'unmapped' check (mapping_status in ('unmapped','mapped','approved','retired')),
  is_fixture boolean not null default false,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.b2b_quote_requests (
  id uuid primary key default gen_random_uuid(),
  public_reference text not null unique default ('RFQ-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  capability_application_id uuid not null references public.fulfillment_applications(id) on delete restrict,
  requester_user_id uuid not null references auth.users(id) on delete restrict,
  requester_organization_id uuid references public.organizations(id) on delete restrict,
  need_summary text not null,
  service_area text,
  quantity_capacity_band text,
  target_timeline text,
  confidential_terms text,
  terms_shared_at timestamptz,
  status text not null default 'sent' check (status in ('draft','sent','acknowledged','clarification_requested','quoted','declined','closed','withdrawn')),
  provider_response text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index b2b_profiles_type_idx on public.b2b_public_capability_profiles(profile_type, published, display_name);
create index b2b_links_application_idx on public.b2b_marketplace_links(application_id, publication_state);
create index b2b_rfq_provider_idx on public.b2b_quote_requests(capability_application_id, status, created_at desc);
create index b2b_rfq_requester_idx on public.b2b_quote_requests(requester_user_id, status, created_at desc);

create or replace function public.can_access_b2b_quote(target_id uuid) returns boolean
language sql stable security definer set search_path=public as $$
  select exists (
    select 1 from public.b2b_quote_requests q
    join public.fulfillment_applications a on a.id=q.capability_application_id
    where q.id=target_id and (q.requester_user_id=auth.uid() or a.created_by=auth.uid()
      or public.is_organization_member(a.organization_id, array['owner','administrator','editor']::public.organization_member_role[]))
  );
$$;

alter table public.b2b_application_drafts enable row level security;
alter table public.b2b_capability_reviews enable row level security;
alter table public.b2b_public_capability_profiles enable row level security;
alter table public.b2b_marketplace_links enable row level security;
alter table public.b2b_content_mappings enable row level security;
alter table public.b2b_quote_requests enable row level security;

create policy b2b_drafts_select on public.b2b_application_drafts for select to authenticated using (public.can_access_fulfillment_application(application_id));
create policy b2b_drafts_write on public.b2b_application_drafts for all to authenticated using (public.can_edit_fulfillment_application(application_id)) with check (last_saved_by=auth.uid() and public.can_edit_fulfillment_application(application_id));
create policy b2b_reviews_select on public.b2b_capability_reviews for select to authenticated using (public.can_access_fulfillment_application(application_id));
create policy b2b_public_anon_select on public.b2b_public_capability_profiles for select to anon using (published);
create policy b2b_public_member_select on public.b2b_public_capability_profiles for select to authenticated using (published or public.can_access_fulfillment_application(application_id));
create policy b2b_links_public_select on public.b2b_marketplace_links for select to anon using (verified_at is not null and publication_state='published');
create policy b2b_links_member_select on public.b2b_marketplace_links for select to authenticated using ((verified_at is not null and publication_state='published') or public.can_access_fulfillment_application(application_id));
create policy b2b_links_owner_write on public.b2b_marketplace_links for all to authenticated using (public.can_edit_fulfillment_application(application_id)) with check (created_by=auth.uid() and verified_by is null and verified_at is null and public.can_edit_fulfillment_application(application_id));
create policy b2b_rfq_select on public.b2b_quote_requests for select to authenticated using (public.can_access_b2b_quote(id));
create policy b2b_rfq_insert on public.b2b_quote_requests for insert to authenticated with check (requester_user_id=auth.uid() and exists(select 1 from public.b2b_public_capability_profiles p where p.application_id=capability_application_id and p.published));
create policy b2b_rfq_update on public.b2b_quote_requests for update to authenticated using (public.can_access_b2b_quote(id)) with check (public.can_access_b2b_quote(id));
-- Content mappings and review/public writes are server/reviewer operations only.

revoke all on public.b2b_application_drafts, public.b2b_capability_reviews, public.b2b_public_capability_profiles, public.b2b_marketplace_links, public.b2b_content_mappings, public.b2b_quote_requests from public, anon, authenticated;
grant select on public.b2b_public_capability_profiles, public.b2b_marketplace_links to anon, authenticated;
grant select on public.b2b_application_drafts, public.b2b_capability_reviews, public.b2b_quote_requests to authenticated;
revoke execute on function public.can_access_b2b_quote(uuid) from public, anon;
grant execute on function public.can_access_b2b_quote(uuid) to authenticated;

comment on table public.b2b_marketplace_links is 'MarketplacePH identifiers and synchronization metadata only; never a second editable product or store catalog.';
comment on table public.b2b_content_mappings is 'Legacy content remains non-public until explicitly mapped and approved; fixtures must never become live directory results.';
comment on column public.provider_capabilities.confidential_commercial_terms is 'Private to the applicant and assigned reviewer; never projected to the public profile.';
