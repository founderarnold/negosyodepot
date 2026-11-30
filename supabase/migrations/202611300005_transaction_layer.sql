-- Prompt 13: shared matching and transaction controls. Staging/local only.
create table public.fulfillment_design_approvals (
  design_area text primary key check (design_area in ('operating','accounting','fees','custody','payment_confirmation','disputes','legal')),
  design_version text not null,
  status text not null check (status in ('approved','revoked','superseded')),
  approved_by uuid not null references auth.users(id) on delete restrict,
  approved_at timestamptz not null,
  notes text,
  updated_at timestamptz not null default now()
);

create table public.fulfillment_service_requests (
  id uuid primary key default gen_random_uuid(), transaction_id uuid not null unique references public.fulfillment_transactions(id) on delete restrict,
  requester_application_id uuid not null references public.fulfillment_applications(id) on delete restrict,
  requester_role text not null check (requester_role in ('brand_owner','hub_operator')),
  target_roles text[] not null check (cardinality(target_roles)>0), service_types text[] not null check (cardinality(service_types)>0),
  coverage_level text not null check (coverage_level in ('city_municipality','province','region','multiple_regions','national','lane')),
  coverage_areas text[] not null, constraints jsonb not null default '{}'::jsonb check(jsonb_typeof(constraints)='object'),
  capacity_band text, availability_from timestamptz, availability_until timestamptz, status text not null default 'open' check(status in ('draft','open','matching','matched','accepted','cancelled','expired')),
  request_version bigint not null default 1, created_by uuid not null references auth.users(id) on delete restrict, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check(availability_until is null or availability_from is null or availability_until>availability_from)
);

create table public.fulfillment_match_candidates (
  id uuid primary key default gen_random_uuid(), service_request_id uuid not null references public.fulfillment_service_requests(id) on delete restrict,
  matched_application_id uuid not null references public.fulfillment_applications(id) on delete restrict, matched_organization_id uuid not null references public.organizations(id) on delete restrict,
  matched_role text not null check(matched_role in ('hub_operator','logistics_provider','b2b_provider')), score integer not null check(score between 0 and 100),
  match_reasons jsonb not null default '[]'::jsonb check(jsonb_typeof(match_reasons)='array'), constraints_checked jsonb not null default '{}'::jsonb check(jsonb_typeof(constraints_checked)='object'),
  status text not null default 'suggested' check(status in ('suggested','interested','quoted','accepted','declined','expired')), generated_by text not null check(generated_by in ('rules_v1','administrator')),
  quote_summary text, quote_amount_minor bigint check(quote_amount_minor is null or quote_amount_minor>=0), quote_currency char(3) not null default 'PHP', quote_valid_until timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(service_request_id,matched_application_id)
);

create table public.transaction_party_acceptances (
  id uuid primary key default gen_random_uuid(), transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  party_organization_id uuid references public.organizations(id) on delete restrict, party_user_id uuid references auth.users(id) on delete restrict,
  acceptance_type text not null check(acceptance_type in ('service_scope','product_snapshot','price_snapshot','fees','custody','shipment_assignment','payment_confirmation','reconciliation')),
  accepted_version bigint not null check(accepted_version>0), decision text not null check(decision in ('accepted','rejected','changes_requested')),
  note text, decided_by uuid not null references auth.users(id) on delete restrict, decided_at timestamptz not null default now(),
  unique(transaction_id,acceptance_type,party_organization_id,party_user_id,accepted_version), check(party_organization_id is not null or party_user_id is not null)
);

create table public.transaction_product_snapshots (
  id uuid primary key default gen_random_uuid(), transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  projection_id uuid not null references public.marketplace_catalog_projections(id) on delete restrict, sku_link_id uuid not null references public.marketplace_sku_links(id) on delete restrict,
  source_listing_id text not null, source_sku_id text not null, title_snapshot text not null, option_snapshot jsonb not null default '{}'::jsonb,
  image_urls_snapshot text[] not null default '{}', catalog_version bigint not null, price_version bigint, inventory_version bigint,
  price_snapshot_minor bigint not null check(price_snapshot_minor>=0), currency char(3) not null default 'PHP', quantity integer not null check(quantity>0),
  packaging_storage_requirements text, snapshot_hash text not null, created_at timestamptz not null default now(), unique(transaction_id,sku_link_id)
);

alter table public.transaction_fee_line_items add column fee_category text not null default 'fulfillment' check(fee_category in ('product','packaging','storage','packing','fulfillment','shipping','override_commission','administration','miscellaneous','automation','discount','tax','adjustment')),
 add column payer_organization_id uuid references public.organizations(id) on delete restrict,
 add column payee_organization_id uuid references public.organizations(id) on delete restrict,
 add column explanation text, add column line_version bigint not null default 1 check(line_version>0), add column accepted_by uuid references auth.users(id) on delete restrict, add column accepted_at timestamptz,
 add constraint fee_misc_explanation_check check(fee_category<>'miscellaneous' or char_length(coalesce(explanation,''))>=20),
 add constraint fee_party_check check(payer_organization_id is null or payee_organization_id is null or payer_organization_id<>payee_organization_id);

create table public.inventory_receipt_details (
  id uuid primary key default gen_random_uuid(), transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict, ledger_event_id uuid not null unique references public.inventory_ledger(id) on delete restrict,
  shipment_id uuid references public.shipments(id) on delete restrict, expected_quantity integer not null check(expected_quantity>=0), accepted_quantity integer not null check(accepted_quantity>=0),
  rejected_quantity integer not null default 0 check(rejected_quantity>=0), damaged_quantity integer not null default 0 check(damaged_quantity>=0), quarantined_quantity integer not null default 0 check(quarantined_quantity>=0),
  discrepancy_note text, received_by uuid not null references auth.users(id) on delete restrict, received_at timestamptz not null default now(),
  check(accepted_quantity+rejected_quantity+damaged_quantity+quarantined_quantity<=expected_quantity)
);

create table public.inventory_allocation_zones (
  allocation_id uuid primary key references public.fulfillment_allocations(id) on delete restrict, zone_type text not null check(zone_type in ('display','backroom','packing','dispatch_staging','returns','quarantine')),
  quantity integer not null check(quantity>0), version bigint not null default 1, updated_by uuid not null references auth.users(id) on delete restrict, updated_at timestamptz not null default now()
);

alter table public.payment_declarations add column payment_method text check(payment_method in ('walk_in_cash','rider_pickup','e_wallet','bank_transfer')),
 add column payer_organization_id uuid references public.organizations(id) on delete restrict,
 add column payee_organization_id uuid references public.organizations(id) on delete restrict,
 add column occurred_at timestamptz, add column safe_reference text,
 add constraint payment_party_check check(payer_organization_id is null or payee_organization_id is null or payer_organization_id<>payee_organization_id);

create table public.payment_evidence (
  id uuid primary key default gen_random_uuid(), declaration_id uuid not null references public.payment_declarations(id) on delete restrict,
  uploaded_by uuid not null references auth.users(id) on delete restrict, object_path text not null unique, original_filename text not null, content_type text not null,
  byte_size bigint not null check(byte_size between 1 and 10485760), sha256 text not null, review_status text not null default 'pending' check(review_status in ('pending','accepted','rejected','expired')),
  created_at timestamptz not null default now()
);
create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(), declaration_id uuid not null references public.payment_declarations(id) on delete restrict,
  fee_line_item_id uuid references public.transaction_fee_line_items(id) on delete restrict, amount_minor bigint not null check(amount_minor>=0), currency char(3) not null default 'PHP',
  allocated_by uuid not null references auth.users(id) on delete restrict, created_at timestamptz not null default now()
);
create table public.payment_status_history (
  id uuid primary key default gen_random_uuid(), declaration_id uuid not null references public.payment_declarations(id) on delete restrict,
  from_status text, to_status text not null, reason_code text, actor_user_id uuid not null references auth.users(id) on delete restrict, event_id text not null unique, created_at timestamptz not null default now()
);

alter table public.transaction_messages add column message_category text not null default 'clarification' check(message_category in ('inquiry','observation','complaint','clarification','resolution','system'));
alter table public.fulfillment_documents drop constraint fulfillment_documents_document_type_check;
alter table public.fulfillment_documents add constraint fulfillment_documents_document_type_check check(document_type in ('order_slip','service_agreement','packing_list','shipping_manifest','waybill','stock_transfer_receipt','acknowledgement_receipt','handoff_receipt','condition_report','fee_statement','reconciliation_report','dispute_record','other'));
alter table public.fulfillment_documents add column document_number text unique, add column acknowledgement_label text not null default 'Internal acknowledgement — not an official receipt';
create table public.fulfillment_document_payloads (
  id uuid primary key default gen_random_uuid(), document_id uuid not null references public.fulfillment_documents(id) on delete restrict, version integer not null check(version>0),
  payload jsonb not null check(jsonb_typeof(payload)='object'), payload_hash text not null, created_by uuid not null references auth.users(id) on delete restrict, created_at timestamptz not null default now(), unique(document_id,version)
);
create table public.fulfillment_document_acknowledgements (
  id uuid primary key default gen_random_uuid(), document_id uuid not null references public.fulfillment_documents(id) on delete restrict, version integer not null,
  party_organization_id uuid references public.organizations(id) on delete restrict, acknowledged_by uuid not null references auth.users(id) on delete restrict,
  acknowledgement_type text not null check(acknowledgement_type in ('received','reviewed','accepted','rejected')), note text, acknowledged_at timestamptz not null default now(), unique(document_id,version,acknowledged_by)
);

create table public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete restrict, critical_stock boolean not null default true, shipment_exceptions boolean not null default true,
  payment_discrepancies boolean not null default true, disputes boolean not null default true, quiet_hours_start time, quiet_hours_end time, timezone text not null default 'Asia/Manila',
  escalation_after_minutes integer not null default 1440 check(escalation_after_minutes between 15 and 10080), updated_at timestamptz not null default now()
);
create table public.notification_deliveries (
  id uuid primary key default gen_random_uuid(), notification_id uuid not null references public.transaction_notifications(id) on delete restrict, deduplication_key text not null unique,
  channel text not null check(channel in ('in_app','email','sms','push')), attempt_count integer not null default 0, next_attempt_at timestamptz, acknowledged_at timestamptz, escalated_at timestamptz,
  last_error_code text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.fulfillment_conduct_reports (
  id uuid primary key default gen_random_uuid(), transaction_id uuid references public.fulfillment_transactions(id) on delete restrict, reported_by uuid not null references auth.users(id) on delete restrict,
  reported_user_id uuid references auth.users(id) on delete restrict, reported_organization_id uuid references public.organizations(id) on delete restrict,
  category text not null check(category in ('circumvention','fraud','harassment','privacy','unsafe_activity','other')), summary text not null check(char_length(summary) between 20 and 1200),
  exception_claimed text check(exception_claimed is null or exception_claimed in ('emergency','safety','legal','accessibility','outage')),
  status text not null default 'reported' check(status in ('reported','triaged','investigating','actioned','dismissed','closed')), assigned_to uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.fulfillment_enforcement_actions (
  id uuid primary key default gen_random_uuid(), report_id uuid not null references public.fulfillment_conduct_reports(id) on delete restrict, action_type text not null check(action_type in ('warning','feature_restriction','temporary_suspension','permanent_suspension','no_action')),
  proportionality_reason text not null, effective_at timestamptz, expires_at timestamptz, decided_by uuid not null references auth.users(id) on delete restrict, created_at timestamptz not null default now(), check(expires_at is null or effective_at is null or expires_at>effective_at)
);
create table public.fulfillment_enforcement_appeals (
  id uuid primary key default gen_random_uuid(), enforcement_action_id uuid not null references public.fulfillment_enforcement_actions(id) on delete restrict, appellant_user_id uuid not null references auth.users(id) on delete restrict,
  grounds text not null check(char_length(grounds) between 20 and 1200), status text not null default 'submitted' check(status in ('submitted','under_review','upheld','modified','overturned','closed')), reviewed_by uuid references auth.users(id) on delete set null, decision_note text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.fulfillment_command_receipts (
  id uuid primary key default gen_random_uuid(), actor_user_id uuid not null references auth.users(id) on delete restrict, command_name text not null, idempotency_key text not null,
  request_hash text not null, response_summary jsonb not null default '{}'::jsonb, status text not null check(status in ('processing','succeeded','failed')), created_at timestamptz not null default now(), completed_at timestamptz, unique(actor_user_id,command_name,idempotency_key)
);
create table public.fulfillment_rate_limits (
  actor_user_id uuid not null references auth.users(id) on delete restrict, action_scope text not null, window_started_at timestamptz not null, request_count integer not null default 1, updated_at timestamptz not null default now(), primary key(actor_user_id,action_scope,window_started_at)
);

create or replace function public.fulfillment_design_is_approved() returns boolean language sql stable security definer set search_path=public as $$
 select count(*)=7 from public.fulfillment_design_approvals where status='approved' and design_area in ('operating','accounting','fees','custody','payment_confirmation','disputes','legal');
$$;
create or replace function public.append_inventory_event_atomic(target_transaction uuid,target_sku uuid,target_location uuid,event_kind text,delta integer,stock_condition text,expected_version bigint,command_event_id text,actor uuid,metadata jsonb default '{}'::jsonb,compensates uuid default null) returns table(ledger_id uuid,new_version bigint) language plpgsql security definer set search_path=public as $$
declare current_version bigint;new_id uuid;begin
 if not public.fulfillment_design_is_approved() then raise exception 'design_approval_required';end if;
 if delta=0 then raise exception 'zero_inventory_delta';end if;
 -- Serialize one SKU/location aggregate without locking an aggregate query.
 perform pg_advisory_xact_lock(hashtextextended(target_sku::text||':'||target_location::text,0));
 select coalesce(max(aggregate_version),0) into current_version from public.inventory_ledger where sku_link_id=target_sku and custody_location_id=target_location;
 if current_version<>expected_version then raise exception 'inventory_version_conflict';end if;
 insert into public.inventory_ledger(transaction_id,sku_link_id,custody_location_id,event_type,quantity_delta,condition,event_id,aggregate_version,correlation_id,compensates_ledger_id,actor_user_id,safe_metadata,occurred_at)
 values(target_transaction,target_sku,target_location,event_kind,delta,stock_condition,command_event_id,current_version+1,gen_random_uuid(),compensates,actor,metadata,now()) returning id into new_id;
 insert into public.integration_outbox(destination_system,event_type,aggregate_type,aggregate_id,aggregate_version,idempotency_key,payload,status) values('marketplaceph','fulfillment.stock_event','inventory_ledger',new_id::text,current_version+1,command_event_id,jsonb_build_object('eventId',command_event_id,'skuLinkId',target_sku,'locationId',target_location,'eventType',event_kind,'quantityDelta',delta,'condition',stock_condition),'pending');
 return query select new_id,current_version+1;end;$$;

create trigger payment_history_append_only before update or delete on public.payment_status_history for each row execute function public.prevent_append_only_change();
create trigger product_snapshot_append_only before update or delete on public.transaction_product_snapshots for each row execute function public.prevent_append_only_change();
create trigger party_acceptance_append_only before update or delete on public.transaction_party_acceptances for each row execute function public.prevent_append_only_change();
create trigger document_payload_append_only before update or delete on public.fulfillment_document_payloads for each row execute function public.prevent_append_only_change();

do $$ declare n text;begin foreach n in array array['fulfillment_design_approvals','fulfillment_service_requests','fulfillment_match_candidates','transaction_party_acceptances','transaction_product_snapshots','inventory_receipt_details','inventory_allocation_zones','payment_evidence','payment_allocations','payment_status_history','fulfillment_document_payloads','fulfillment_document_acknowledgements','notification_preferences','notification_deliveries','fulfillment_conduct_reports','fulfillment_enforcement_actions','fulfillment_enforcement_appeals','fulfillment_command_receipts','fulfillment_rate_limits'] loop execute format('alter table public.%I enable row level security',n);end loop;end$$;

create policy service_requests_select on public.fulfillment_service_requests for select to authenticated using(public.can_access_transaction(transaction_id));
create policy match_candidates_select on public.fulfillment_match_candidates for select to authenticated using(exists(select 1 from public.fulfillment_service_requests r where r.id=service_request_id and public.can_access_transaction(r.transaction_id)) or public.can_access_fulfillment_application(matched_application_id));
create policy party_acceptances_select on public.transaction_party_acceptances for select to authenticated using(public.can_access_transaction(transaction_id));
create policy product_snapshots_select on public.transaction_product_snapshots for select to authenticated using(public.can_access_transaction(transaction_id));
create policy receipt_details_select on public.inventory_receipt_details for select to authenticated using(public.can_access_transaction(transaction_id));
create policy allocation_zones_select on public.inventory_allocation_zones for select to authenticated using(exists(select 1 from public.fulfillment_allocations a where a.id=allocation_id and public.can_access_transaction(a.transaction_id)));
create policy payment_evidence_select on public.payment_evidence for select to authenticated using(exists(select 1 from public.payment_declarations d where d.id=declaration_id and public.can_access_transaction(d.transaction_id)));
create policy payment_allocations_select on public.payment_allocations for select to authenticated using(exists(select 1 from public.payment_declarations d where d.id=declaration_id and public.can_access_transaction(d.transaction_id)));
create policy payment_history_select on public.payment_status_history for select to authenticated using(exists(select 1 from public.payment_declarations d where d.id=declaration_id and public.can_access_transaction(d.transaction_id)));
create policy document_payloads_select on public.fulfillment_document_payloads for select to authenticated using(exists(select 1 from public.fulfillment_documents d where d.id=document_id and public.can_access_transaction(d.transaction_id)));
create policy document_ack_select on public.fulfillment_document_acknowledgements for select to authenticated using(exists(select 1 from public.fulfillment_documents d where d.id=document_id and public.can_access_transaction(d.transaction_id)));
create policy notification_preferences_self_select on public.notification_preferences for select to authenticated using(user_id=auth.uid());
create policy notification_deliveries_recipient_select on public.notification_deliveries for select to authenticated using(exists(select 1 from public.transaction_notifications n where n.id=notification_id and n.recipient_user_id=auth.uid()));
create policy conduct_reports_party_select on public.fulfillment_conduct_reports for select to authenticated using(reported_by=auth.uid() or assigned_to=auth.uid());
create policy enforcement_actions_subject_select on public.fulfillment_enforcement_actions for select to authenticated using(exists(select 1 from public.fulfillment_conduct_reports r where r.id=report_id and (r.reported_by=auth.uid() or r.reported_user_id=auth.uid() or r.assigned_to=auth.uid())));
create policy appeals_party_select on public.fulfillment_enforcement_appeals for select to authenticated using(appellant_user_id=auth.uid() or reviewed_by=auth.uid());
create policy command_receipts_self_select on public.fulfillment_command_receipts for select to authenticated using(actor_user_id=auth.uid());

revoke all on public.fulfillment_design_approvals,public.fulfillment_service_requests,public.fulfillment_match_candidates,public.transaction_party_acceptances,public.transaction_product_snapshots,public.inventory_receipt_details,public.inventory_allocation_zones,public.payment_evidence,public.payment_allocations,public.payment_status_history,public.fulfillment_document_payloads,public.fulfillment_document_acknowledgements,public.notification_preferences,public.notification_deliveries,public.fulfillment_conduct_reports,public.fulfillment_enforcement_actions,public.fulfillment_enforcement_appeals,public.fulfillment_command_receipts,public.fulfillment_rate_limits from public,anon,authenticated;
grant select on public.fulfillment_service_requests,public.fulfillment_match_candidates,public.transaction_party_acceptances,public.transaction_product_snapshots,public.inventory_receipt_details,public.inventory_allocation_zones,public.payment_evidence,public.payment_allocations,public.payment_status_history,public.fulfillment_document_payloads,public.fulfillment_document_acknowledgements,public.notification_preferences,public.notification_deliveries,public.fulfillment_conduct_reports,public.fulfillment_enforcement_actions,public.fulfillment_enforcement_appeals,public.fulfillment_command_receipts to authenticated;
revoke execute on function public.fulfillment_design_is_approved(),public.append_inventory_event_atomic(uuid,uuid,uuid,text,integer,text,bigint,text,uuid,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.fulfillment_design_is_approved(),public.append_inventory_event_atomic(uuid,uuid,uuid,text,integer,text,bigint,text,uuid,jsonb,uuid) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('fulfillment-payment-evidence','fulfillment-payment-evidence',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp']) on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
comment on table public.fulfillment_design_approvals is 'No automated custody, accounting, fee, payment-confirmation, dispute, or legal workflow runs until all required owner design approvals are active.';
comment on table public.transaction_product_snapshots is 'Immutable transaction snapshot of MarketplacePH identifiers, catalog/price versions and approved commercial facts; never an editable catalog.';
comment on table public.payment_declarations is 'External payment evidence only. NegosyoDepot does not process or hold funds and stores no reusable financial credentials.';
