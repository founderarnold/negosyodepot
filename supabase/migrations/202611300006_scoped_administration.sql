-- Prompt 14: least-privilege fulfillment administration. Local/staging only.
create table public.fulfillment_reviewer_scopes(
 id uuid primary key default gen_random_uuid(),reviewer_user_id uuid not null references auth.users(id) on delete restrict,
 role_scope public.fulfillment_role not null,geography_level text not null check(geography_level in('city_municipality','province','region','national')),
 geography_names text[] not null,can_review_evidence boolean not null default false,can_accredit boolean not null default false,can_reconcile boolean not null default false,
 status text not null default 'active' check(status in('active','suspended','revoked')),conflict_of_interest_note text,assigned_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(reviewer_user_id,role_scope,geography_level,geography_names)
);
create table public.application_review_dimensions(
 id uuid primary key default gen_random_uuid(),application_id uuid not null references public.fulfillment_applications(id) on delete restrict,
 dimension text not null check(dimension in('profile_completeness','identity_verification','organization_verification','capability_review','program_accreditation')),
 status text not null check(status in('not_started','in_review','passed','correction_required','failed','expired')),
 user_visible_reason text,internal_reason text,reviewed_by uuid not null references auth.users(id) on delete restrict,reviewed_at timestamptz not null default now(),
 unique(application_id,dimension)
);
create table public.fulfillment_reconciliation_cases(
 id uuid primary key default gen_random_uuid(),transaction_id uuid references public.fulfillment_transactions(id) on delete restrict,
 case_type text not null check(case_type in('catalog_sync_failure','stock_mismatch','shipment_discrepancy','fee_dispute','payment_confirmation_conflict','document_correction','complaint','suspected_circumvention')),
 geography_name text,role_scope public.fulfillment_role,severity text not null default 'normal' check(severity in('normal','high','critical')),
 status text not null default 'open' check(status in('open','assigned','investigating','correction_required','resolved','dismissed')),
 summary text not null,assigned_to uuid references auth.users(id) on delete set null,created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.high_impact_change_requests(
 id uuid primary key default gen_random_uuid(),transaction_id uuid references public.fulfillment_transactions(id) on delete restrict,
 change_domain text not null check(change_domain in('stock','fee','payment','refund','commission','application_status')),
 target_type text not null,target_id uuid,proposed_change jsonb not null check(jsonb_typeof(proposed_change)='object'),reason_code text not null,evidence_references text[] not null,
 required_approvals integer not null default 2 check(required_approvals between 2 and 3),status text not null default 'pending' check(status in('pending','approved','rejected','applied','cancelled')),
 requested_by uuid not null references auth.users(id) on delete restrict,requested_at timestamptz not null default now(),decided_at timestamptz,
 check(cardinality(evidence_references)>0)
);
create table public.high_impact_change_approvals(
 request_id uuid not null references public.high_impact_change_requests(id) on delete restrict,reviewer_user_id uuid not null references auth.users(id) on delete restrict,
 decision text not null check(decision in('approve','reject')),conflict_checked boolean not null,conflict_note text,decided_at timestamptz not null default now(),primary key(request_id,reviewer_user_id)
);
create table public.fulfillment_export_audit(
 id uuid primary key default gen_random_uuid(),requested_by uuid not null references auth.users(id) on delete restrict,export_type text not null,
 scope_summary jsonb not null check(jsonb_typeof(scope_summary)='object'),row_count integer not null default 0,reason_code text not null,status text not null check(status in('requested','generated','denied','expired')),
 expires_at timestamptz,created_at timestamptz not null default now()
);
do $$ declare n text;begin foreach n in array array['fulfillment_reviewer_scopes','application_review_dimensions','fulfillment_reconciliation_cases','high_impact_change_requests','high_impact_change_approvals','fulfillment_export_audit'] loop execute format('alter table public.%I enable row level security',n);execute format('revoke all on public.%I from public,anon,authenticated',n);end loop;end$$;
create policy reviewer_scope_self on public.fulfillment_reviewer_scopes for select to authenticated using(reviewer_user_id=auth.uid());
create policy review_dimensions_applicant on public.application_review_dimensions for select to authenticated using(exists(select 1 from public.fulfillment_applications a where a.id=application_id and a.created_by=auth.uid()) or exists(select 1 from public.application_review_assignments r where r.application_id=application_id and r.reviewer_user_id=auth.uid() and r.status in('assigned','accepted')));
create policy reconciliation_assignee on public.fulfillment_reconciliation_cases for select to authenticated using(assigned_to=auth.uid());
create policy high_impact_requester on public.high_impact_change_requests for select to authenticated using(requested_by=auth.uid() or exists(select 1 from public.high_impact_change_approvals a where a.request_id=id and a.reviewer_user_id=auth.uid()));
create policy high_impact_approval_self on public.high_impact_change_approvals for select to authenticated using(reviewer_user_id=auth.uid());
create policy export_self on public.fulfillment_export_audit for select to authenticated using(requested_by=auth.uid());
grant select on public.fulfillment_reviewer_scopes,public.application_review_dimensions,public.fulfillment_reconciliation_cases,public.high_impact_change_requests,public.high_impact_change_approvals,public.fulfillment_export_audit to authenticated;
comment on table public.high_impact_change_requests is 'High-risk proposals require evidence, reason code, and at least two independent reviewers before application.';
