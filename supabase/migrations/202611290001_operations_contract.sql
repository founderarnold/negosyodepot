-- Prompt 5: additive MarketplacePH projection and NegosyoDepot fulfillment operations contract.
-- Isolated staging only. No production data, sample partners, accreditations, or secrets.

create type public.review_assignment_status as enum ('assigned', 'accepted', 'completed', 'revoked');
create type public.transaction_status as enum ('draft', 'requested', 'accepted', 'in_progress', 'on_hold', 'completed', 'cancelled', 'disputed', 'archived');
create type public.reservation_status as enum ('pending_source_acceptance', 'accepted', 'rejected', 'allocated', 'released', 'expired', 'cancelled');
create type public.shipment_status as enum ('planned', 'ready', 'handed_off', 'in_transit', 'delivered', 'exception', 'returned', 'cancelled');
create type public.dispute_status as enum ('open', 'under_review', 'awaiting_information', 'resolved', 'closed');

create table public.ecosystem_organization_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete restrict,
  issuer text not null default 'flameph' check (issuer = 'flameph'),
  source_organization_id text not null,
  source_version text,
  linked_by uuid not null references auth.users(id) on delete restrict,
  linked_at timestamptz not null default now(),
  last_verified_at timestamptz not null default now(),
  unique (issuer, source_organization_id)
);

-- Source-labelled profile projection. Writes are server-only; users select their own rows.
create table public.profile_field_projections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  organization_id uuid references public.organizations(id) on delete restrict,
  consent_id uuid not null references public.profile_sync_consents(id) on delete restrict,
  field_name text not null check (field_name in ('display_name', 'avatar_url', 'verified_email', 'membership_status', 'membership_tier', 'chapter', 'organization_identity')),
  field_value jsonb not null,
  source_system text not null default 'flameph' check (source_system = 'flameph'),
  source_version text not null,
  destination_visibility text not null check (destination_visibility in ('private', 'organization', 'members', 'public')),
  is_published boolean not null default false,
  source_updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  unpublished_at timestamptz,
  unique (user_id, organization_id, field_name),
  check (is_published = false or destination_visibility in ('members', 'public')),
  check (unpublished_at is null or is_published = false)
);

-- Reviewers and administrators receive no blanket access. Assignment is explicit and bounded.
create table public.application_review_assignments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.fulfillment_applications(id) on delete restrict,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  review_scope text not null check (review_scope in ('application', 'evidence', 'service_area', 'accreditation')),
  status public.review_assignment_status not null default 'assigned',
  assigned_by uuid not null references auth.users(id) on delete restrict,
  assigned_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (application_id, reviewer_user_id, review_scope),
  check (completed_at is null or status in ('completed', 'revoked'))
);

-- Read-only MarketplacePH public/catalog projection. Private integration metadata is separated.
create table public.marketplace_catalog_projections (
  id uuid primary key default gen_random_uuid(),
  source_listing_id text not null unique,
  organization_id uuid references public.organizations(id) on delete restrict,
  title text not null check (char_length(title) between 2 and 200),
  description text not null default '',
  image_urls text[] not null default '{}',
  publication_state text not null check (publication_state in ('draft', 'published', 'paused', 'unpublished', 'archived')),
  commercial_price_minor bigint check (commercial_price_minor is null or commercial_price_minor >= 0),
  currency char(3) not null default 'PHP' check (currency = 'PHP'),
  catalog_version bigint not null check (catalog_version > 0),
  price_version bigint check (price_version is null or price_version > 0),
  approved_public boolean not null default false,
  source_updated_at timestamptz not null,
  projected_at timestamptz not null default now(),
  fresh_until timestamptz not null,
  unpublished_at timestamptz,
  check (publication_state <> 'published' or unpublished_at is null)
);

create table public.marketplace_catalog_private (
  projection_id uuid primary key references public.marketplace_catalog_projections(id) on delete restrict,
  source_payload_sha256 text not null,
  source_store_id text not null,
  integration_notes text,
  last_event_id text not null,
  updated_at timestamptz not null default now()
);

create table public.marketplace_sku_links (
  id uuid primary key default gen_random_uuid(),
  projection_id uuid not null references public.marketplace_catalog_projections(id) on delete restrict,
  source_sku_id text not null unique,
  merchant_sku text,
  option_summary jsonb not null default '{}'::jsonb check (jsonb_typeof(option_summary) = 'object'),
  publication_state text not null check (publication_state in ('draft', 'published', 'paused', 'unpublished', 'archived')),
  commercial_price_minor bigint check (commercial_price_minor is null or commercial_price_minor >= 0),
  currency char(3) not null default 'PHP' check (currency = 'PHP'),
  catalog_version bigint not null check (catalog_version > 0),
  price_version bigint check (price_version is null or price_version > 0),
  inventory_version bigint check (inventory_version is null or inventory_version > 0),
  approved_public boolean not null default false,
  source_updated_at timestamptz not null,
  projected_at timestamptz not null default now(),
  unique (projection_id, source_sku_id)
);

create table public.custody_locations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  hub_application_id uuid references public.fulfillment_applications(id) on delete restrict,
  location_type text not null check (location_type in ('brand_site', 'hub', 'staging_area', 'carrier', 'returns_area')),
  public_name text not null,
  private_address text,
  psgc_code text,
  status text not null default 'active' check (status in ('active', 'inactive', 'suspended')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.fulfillment_transactions (
  id uuid primary key default gen_random_uuid(),
  reference_number text not null unique default ('NFT-' || to_char(clock_timestamp(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  created_by uuid not null references auth.users(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  marketplace_order_reference text,
  status public.transaction_status not null default 'draft',
  currency char(3) not null default 'PHP' check (currency = 'PHP'),
  source_version bigint not null default 1 check (source_version > 0),
  idempotency_key text not null,
  requested_at timestamptz,
  accepted_at timestamptz,
  completed_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (created_by, idempotency_key)
);

create table public.fulfillment_transaction_parties (
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  organization_id uuid references public.organizations(id) on delete restrict,
  user_id uuid references auth.users(id) on delete restrict,
  party_role text not null check (party_role in ('brand_owner', 'hub', 'logistics', 'buyer', 'seller', 'operations_contact')),
  status text not null default 'active' check (status in ('invited', 'active', 'removed')),
  created_at timestamptz not null default now(),
  primary key (transaction_id, party_role, organization_id, user_id),
  check (organization_id is not null or user_id is not null)
);

create table public.transaction_assignments (
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  assignee_user_id uuid not null references auth.users(id) on delete restrict,
  assignment_role text not null check (assignment_role in ('operations', 'reconciliation', 'dispute_reviewer')),
  status public.review_assignment_status not null default 'assigned',
  assigned_by uuid not null references auth.users(id) on delete restrict,
  assigned_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (transaction_id, assignee_user_id, assignment_role)
);

create table public.fulfillment_transaction_status_history (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  from_status public.transaction_status,
  to_status public.transaction_status not null,
  reason_code text,
  actor_user_id uuid references auth.users(id) on delete restrict,
  correlation_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table public.hub_display_requests (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid references public.fulfillment_transactions(id) on delete restrict,
  projection_id uuid not null references public.marketplace_catalog_projections(id) on delete restrict,
  brand_organization_id uuid not null references public.organizations(id) on delete restrict,
  hub_location_id uuid not null references public.custody_locations(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'requested' check (status in ('requested', 'under_review', 'accepted', 'rejected', 'withdrawn', 'expired')),
  requested_from timestamptz,
  requested_until timestamptz,
  quantity integer check (quantity is null or quantity > 0),
  public_note text,
  private_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (requested_until is null or requested_from is null or requested_until > requested_from)
);

create table public.brand_forwarding_instructions (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  brand_organization_id uuid not null references public.organizations(id) on delete restrict,
  source_location_id uuid references public.custody_locations(id) on delete restrict,
  destination_location_id uuid not null references public.custody_locations(id) on delete restrict,
  instruction_version integer not null check (instruction_version > 0),
  status text not null default 'draft' check (status in ('draft', 'issued', 'acknowledged', 'completed', 'cancelled')),
  handling_instructions text,
  issued_by uuid references auth.users(id) on delete restrict,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  unique (transaction_id, instruction_version),
  check (source_location_id is null or source_location_id <> destination_location_id)
);

create table public.inventory_reservations (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  sku_link_id uuid not null references public.marketplace_sku_links(id) on delete restrict,
  requested_by uuid not null references auth.users(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  status public.reservation_status not null default 'pending_source_acceptance',
  expected_inventory_version bigint not null check (expected_inventory_version > 0),
  accepted_inventory_version bigint check (accepted_inventory_version is null or accepted_inventory_version > 0),
  price_snapshot_minor bigint not null check (price_snapshot_minor >= 0),
  currency char(3) not null default 'PHP' check (currency = 'PHP'),
  price_version bigint not null check (price_version > 0),
  expires_at timestamptz not null,
  idempotency_key text not null unique,
  source_response_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.inventory_reservation_status_history (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.inventory_reservations(id) on delete restrict,
  from_status public.reservation_status,
  to_status public.reservation_status not null,
  source_inventory_version bigint,
  reason_code text,
  actor_user_id uuid references auth.users(id) on delete restrict,
  event_id text not null unique,
  created_at timestamptz not null default now()
);

create table public.fulfillment_allocations (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  reservation_id uuid not null references public.inventory_reservations(id) on delete restrict,
  sku_link_id uuid not null references public.marketplace_sku_links(id) on delete restrict,
  custody_location_id uuid not null references public.custody_locations(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  status text not null default 'planned' check (status in ('planned', 'allocated', 'picked', 'packed', 'released', 'cancelled')),
  allocated_by uuid references auth.users(id) on delete restrict,
  allocated_at timestamptz,
  released_at timestamptz,
  created_at timestamptz not null default now()
);

-- Append-only operational ledger. Corrections are compensating rows referencing the original event.
create table public.inventory_ledger (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  sku_link_id uuid not null references public.marketplace_sku_links(id) on delete restrict,
  custody_location_id uuid not null references public.custody_locations(id) on delete restrict,
  event_type text not null check (event_type in ('reserved', 'reservation_released', 'received', 'allocated', 'picked', 'packed', 'dispatched', 'returned', 'damaged', 'lost', 'reconciled', 'compensating_adjustment')),
  quantity_delta integer not null check (quantity_delta <> 0),
  condition text not null default 'sellable' check (condition in ('sellable', 'quarantine', 'damaged', 'expired', 'returned', 'unknown')),
  event_id text not null unique,
  aggregate_version bigint not null check (aggregate_version > 0),
  correlation_id uuid not null,
  causation_event_id text,
  compensates_ledger_id uuid references public.inventory_ledger(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete restrict,
  safe_metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(safe_metadata) = 'object'),
  occurred_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  unique (sku_link_id, custody_location_id, aggregate_version),
  check (event_type = 'compensating_adjustment' or compensates_ledger_id is null)
);

create table public.stock_thresholds (
  id uuid primary key default gen_random_uuid(),
  sku_link_id uuid not null references public.marketplace_sku_links(id) on delete restrict,
  custody_location_id uuid not null references public.custody_locations(id) on delete restrict,
  threshold_type text not null check (threshold_type in ('reorder', 'maximum', 'quarantine_alert', 'expiry_alert')),
  quantity integer not null check (quantity >= 0),
  status text not null default 'active' check (status in ('active', 'paused', 'archived')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sku_link_id, custody_location_id, threshold_type)
);

create table public.fee_schedules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  name text not null,
  version integer not null check (version > 0),
  currency char(3) not null default 'PHP' check (currency = 'PHP'),
  status text not null default 'draft' check (status in ('draft', 'active', 'superseded', 'archived')),
  effective_from timestamptz,
  effective_until timestamptz,
  approved_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, name, version),
  check (effective_until is null or effective_from is null or effective_until > effective_from)
);

create table public.fee_schedule_lines (
  id uuid primary key default gen_random_uuid(),
  fee_schedule_id uuid not null references public.fee_schedules(id) on delete restrict,
  fee_code text not null,
  description text not null,
  calculation_type text not null check (calculation_type in ('flat', 'per_unit', 'per_order', 'per_day', 'percentage_bps', 'quoted')),
  amount_minor bigint check (amount_minor is null or amount_minor >= 0),
  rate_basis_points integer check (rate_basis_points is null or rate_basis_points between 0 and 10000),
  public_description text,
  created_at timestamptz not null default now(),
  unique (fee_schedule_id, fee_code)
);

create table public.transaction_fee_line_items (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  fee_schedule_line_id uuid references public.fee_schedule_lines(id) on delete restrict,
  fee_code text not null,
  description_snapshot text not null,
  quantity numeric(14,4) not null default 1 check (quantity > 0),
  unit_amount_minor bigint not null check (unit_amount_minor >= 0),
  total_amount_minor bigint not null check (total_amount_minor >= 0),
  currency char(3) not null default 'PHP' check (currency = 'PHP'),
  status text not null default 'proposed' check (status in ('proposed', 'accepted', 'waived', 'disputed', 'reconciled')),
  created_at timestamptz not null default now()
);

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  origin_location_id uuid not null references public.custody_locations(id) on delete restrict,
  destination_location_id uuid not null references public.custody_locations(id) on delete restrict,
  logistics_organization_id uuid references public.organizations(id) on delete restrict,
  status public.shipment_status not null default 'planned',
  external_tracking_reference text,
  planned_dispatch_at timestamptz,
  dispatched_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (origin_location_id <> destination_location_id)
);

create table public.shipment_status_history (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  from_status public.shipment_status,
  to_status public.shipment_status not null,
  reason_code text,
  actor_user_id uuid references auth.users(id) on delete restrict,
  event_id text not null unique,
  created_at timestamptz not null default now()
);

create table public.shipment_handoffs (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  from_party_organization_id uuid references public.organizations(id) on delete restrict,
  to_party_organization_id uuid references public.organizations(id) on delete restrict,
  handoff_type text not null check (handoff_type in ('pickup', 'linehaul_transfer', 'last_mile_transfer', 'delivery', 'return')),
  quantity integer check (quantity is null or quantity > 0),
  condition text check (condition in ('accepted', 'exception', 'damaged', 'short', 'refused')),
  proof_reference text,
  handed_off_at timestamptz,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);

-- External-payment declarations only. No card, wallet secret, account credential, or money movement.
create table public.payment_declarations (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  declared_by uuid not null references auth.users(id) on delete restrict,
  declaration_type text not null check (declaration_type in ('fee_due', 'external_payment_reported', 'refund_reported', 'adjustment_reported')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null default 'PHP' check (currency = 'PHP'),
  external_reference_hash text,
  status text not null default 'declared' check (status in ('declared', 'under_review', 'confirmed', 'rejected', 'reconciled')),
  declared_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.payment_confirmations (
  id uuid primary key default gen_random_uuid(),
  declaration_id uuid not null references public.payment_declarations(id) on delete restrict,
  confirmed_by uuid not null references auth.users(id) on delete restrict,
  confirmation_status text not null check (confirmation_status in ('confirmed', 'rejected', 'needs_information')),
  safe_reference text,
  confirmed_at timestamptz not null default now(),
  unique (declaration_id, confirmed_by)
);

create table public.payment_reconciliations (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  reconciliation_version integer not null check (reconciliation_version > 0),
  declared_total_minor bigint not null check (declared_total_minor >= 0),
  confirmed_total_minor bigint not null check (confirmed_total_minor >= 0),
  difference_minor bigint not null,
  status text not null check (status in ('balanced', 'difference_open', 'adjusted', 'closed')),
  reconciled_by uuid references auth.users(id) on delete restrict,
  reconciled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (transaction_id, reconciliation_version)
);

create table public.transaction_messages (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  sender_user_id uuid not null references auth.users(id) on delete restrict,
  message_type text not null default 'message' check (message_type in ('message', 'status_note', 'system_notice')),
  body text not null check (char_length(body) between 1 and 4000),
  visibility text not null default 'parties' check (visibility in ('parties', 'operations', 'reviewers')),
  created_at timestamptz not null default now()
);

create table public.transaction_notifications (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid references public.fulfillment_transactions(id) on delete restrict,
  recipient_user_id uuid not null references auth.users(id) on delete restrict,
  notification_type text not null,
  safe_payload jsonb not null default '{}'::jsonb check (jsonb_typeof(safe_payload) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'read', 'dismissed')),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.transaction_disputes (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  opened_by uuid not null references auth.users(id) on delete restrict,
  category text not null check (category in ('quantity', 'condition', 'handoff', 'fee', 'payment_declaration', 'service_level', 'other')),
  summary text not null check (char_length(summary) between 10 and 1000),
  status public.dispute_status not null default 'open',
  assigned_reviewer_id uuid references auth.users(id) on delete restrict,
  resolution_code text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.dispute_status_history (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references public.transaction_disputes(id) on delete restrict,
  from_status public.dispute_status,
  to_status public.dispute_status not null,
  reason_code text,
  actor_user_id uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.fulfillment_documents (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.fulfillment_transactions(id) on delete restrict,
  document_type text not null check (document_type in ('service_agreement', 'packing_list', 'handoff_receipt', 'condition_report', 'fee_statement', 'reconciliation_report', 'dispute_record', 'other')),
  title text not null,
  visibility text not null default 'parties' check (visibility in ('parties', 'operations', 'reviewers')),
  created_by uuid not null references auth.users(id) on delete restrict,
  current_version integer not null default 0 check (current_version >= 0),
  status text not null default 'draft' check (status in ('draft', 'issued', 'superseded', 'void', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.fulfillment_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.fulfillment_documents(id) on delete restrict,
  version integer not null check (version > 0),
  object_path text not null unique,
  content_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 52428800),
  sha256 text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (document_id, version)
);

create index application_review_assignments_reviewer_idx on public.application_review_assignments(reviewer_user_id, status);
create index profile_field_projections_user_idx on public.profile_field_projections(user_id, synced_at desc);
create unique index profile_field_projections_person_unique on public.profile_field_projections(user_id, field_name) where organization_id is null;
create index marketplace_catalog_public_idx on public.marketplace_catalog_projections(publication_state, approved_public, fresh_until);
create index marketplace_sku_projection_idx on public.marketplace_sku_links(projection_id, publication_state);
create index fulfillment_transactions_org_idx on public.fulfillment_transactions(organization_id, status, updated_at desc);
create index transaction_parties_user_idx on public.fulfillment_transaction_parties(user_id, status);
create index transaction_parties_org_idx on public.fulfillment_transaction_parties(organization_id, status);
create index transaction_assignments_user_idx on public.transaction_assignments(assignee_user_id, status);
create index inventory_reservations_transaction_idx on public.inventory_reservations(transaction_id, status);
create index inventory_ledger_lookup_idx on public.inventory_ledger(sku_link_id, custody_location_id, occurred_at);
create index allocations_transaction_idx on public.fulfillment_allocations(transaction_id, status);
create index shipments_transaction_idx on public.shipments(transaction_id, status);
create index messages_transaction_idx on public.transaction_messages(transaction_id, created_at);
create index notifications_recipient_idx on public.transaction_notifications(recipient_user_id, status, created_at desc);
create index disputes_transaction_idx on public.transaction_disputes(transaction_id, status);

create trigger custody_locations_set_updated_at before update on public.custody_locations for each row execute function public.set_updated_at();
create trigger fulfillment_transactions_set_updated_at before update on public.fulfillment_transactions for each row execute function public.set_updated_at();
create trigger hub_display_requests_set_updated_at before update on public.hub_display_requests for each row execute function public.set_updated_at();
create trigger inventory_reservations_set_updated_at before update on public.inventory_reservations for each row execute function public.set_updated_at();
create trigger stock_thresholds_set_updated_at before update on public.stock_thresholds for each row execute function public.set_updated_at();
create trigger shipments_set_updated_at before update on public.shipments for each row execute function public.set_updated_at();
create trigger transaction_disputes_set_updated_at before update on public.transaction_disputes for each row execute function public.set_updated_at();
create trigger fulfillment_documents_set_updated_at before update on public.fulfillment_documents for each row execute function public.set_updated_at();

create or replace function public.prevent_append_only_change()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'append_only_record';
end;
$$;
create trigger inventory_ledger_append_only before update or delete on public.inventory_ledger for each row execute function public.prevent_append_only_change();
create trigger transaction_status_history_append_only before update or delete on public.fulfillment_transaction_status_history for each row execute function public.prevent_append_only_change();
create trigger reservation_status_history_append_only before update or delete on public.inventory_reservation_status_history for each row execute function public.prevent_append_only_change();
create trigger shipment_status_history_append_only before update or delete on public.shipment_status_history for each row execute function public.prevent_append_only_change();
create trigger dispute_status_history_append_only before update or delete on public.dispute_status_history for each row execute function public.prevent_append_only_change();

create or replace function public.is_assigned_application_reviewer(target_application uuid, expected_scopes text[] default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.application_review_assignments a
    join public.platform_role_assignments r on r.user_id = a.reviewer_user_id and r.status = 'active'
    where a.application_id = target_application
      and a.reviewer_user_id = auth.uid()
      and a.status in ('assigned', 'accepted')
      and r.role in ('application_reviewer', 'accreditation_reviewer', 'operations_admin')
      and (expected_scopes is null or a.review_scope = any(expected_scopes))
  );
$$;

create or replace function public.can_access_fulfillment_application(target_application uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.fulfillment_applications a
    where a.id = target_application and (
      a.created_by = auth.uid()
      or (a.organization_id is not null and public.is_organization_member(a.organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[]))
      or public.is_assigned_application_reviewer(a.id, null)
    )
  );
$$;

create or replace function public.can_edit_fulfillment_application(target_application uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.fulfillment_applications a
    where a.id = target_application and (
      ((a.created_by = auth.uid() or (a.organization_id is not null and public.is_organization_member(a.organization_id, array['owner','administrator','editor']::public.organization_member_role[]))) and a.status in ('draft','more_information_required'))
      or public.is_assigned_application_reviewer(a.id, array['application','service_area','accreditation'])
    )
  );
$$;

create or replace function public.guard_member_application_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_assigned_application_reviewer(old.id, array['application','accreditation']) then
    if old.status not in ('draft', 'more_information_required') then raise exception 'application_not_editable'; end if;
    if new.created_by <> old.created_by or new.organization_id is distinct from old.organization_id or new.role <> old.role
       or new.status <> old.status or new.reference_number <> old.reference_number or new.source_system <> old.source_system
       or new.source_application_id is distinct from old.source_application_id or new.decided_at is distinct from old.decided_at
       or new.expires_at is distinct from old.expires_at or new.archived_at is distinct from old.archived_at
    then raise exception 'protected_application_fields'; end if;
  end if;
  return new;
end;
$$;

create or replace function public.guard_service_area_review_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_assigned_application_reviewer(old.application_id, array['service_area','application'])
     and (new.approved <> old.approved or new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at)
  then raise exception 'review_fields_are_protected'; end if;
  return new;
end;
$$;

create or replace function public.guard_provider_review_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_assigned_application_reviewer(old.application_id, array['accreditation','application'])
     and new.credentials_review_status <> old.credentials_review_status
  then raise exception 'review_fields_are_protected'; end if;
  return new;
end;
$$;

create or replace function public.can_access_transaction(target_transaction uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.fulfillment_transactions t
    where t.id = target_transaction and (
      t.created_by = auth.uid()
      or public.is_organization_member(t.organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[])
      or exists (select 1 from public.fulfillment_transaction_parties p where p.transaction_id = t.id and p.status = 'active' and (p.user_id = auth.uid() or (p.organization_id is not null and public.is_organization_member(p.organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[]))))
      or exists (select 1 from public.transaction_assignments a where a.transaction_id = t.id and a.assignee_user_id = auth.uid() and a.status in ('assigned','accepted'))
    )
  );
$$;

create or replace function public.can_manage_transaction(target_transaction uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.fulfillment_transactions t
    where t.id = target_transaction and (
      t.created_by = auth.uid()
      or public.is_organization_member(t.organization_id, array['owner','administrator','editor']::public.organization_member_role[])
      or exists (select 1 from public.transaction_assignments a where a.transaction_id = t.id and a.assignee_user_id = auth.uid() and a.status in ('assigned','accepted'))
    )
  );
$$;

-- RLS is explicit on every new table.
alter table public.application_review_assignments enable row level security;
alter table public.ecosystem_organization_links enable row level security;
alter table public.profile_field_projections enable row level security;
alter table public.marketplace_catalog_projections enable row level security;
alter table public.marketplace_catalog_private enable row level security;
alter table public.marketplace_sku_links enable row level security;
alter table public.custody_locations enable row level security;
alter table public.fulfillment_transactions enable row level security;
alter table public.fulfillment_transaction_parties enable row level security;
alter table public.transaction_assignments enable row level security;
alter table public.fulfillment_transaction_status_history enable row level security;
alter table public.hub_display_requests enable row level security;
alter table public.brand_forwarding_instructions enable row level security;
alter table public.inventory_reservations enable row level security;
alter table public.inventory_reservation_status_history enable row level security;
alter table public.fulfillment_allocations enable row level security;
alter table public.inventory_ledger enable row level security;
alter table public.stock_thresholds enable row level security;
alter table public.fee_schedules enable row level security;
alter table public.fee_schedule_lines enable row level security;
alter table public.transaction_fee_line_items enable row level security;
alter table public.shipments enable row level security;
alter table public.shipment_status_history enable row level security;
alter table public.shipment_handoffs enable row level security;
alter table public.payment_declarations enable row level security;
alter table public.payment_confirmations enable row level security;
alter table public.payment_reconciliations enable row level security;
alter table public.transaction_messages enable row level security;
alter table public.transaction_notifications enable row level security;
alter table public.transaction_disputes enable row level security;
alter table public.dispute_status_history enable row level security;
alter table public.fulfillment_documents enable row level security;
alter table public.fulfillment_document_versions enable row level security;

create policy catalog_public_select on public.marketplace_catalog_projections for select to anon
  using (approved_public and publication_state = 'published' and fresh_until > now());
create policy catalog_member_select on public.marketplace_catalog_projections for select to authenticated
  using ((approved_public and publication_state = 'published' and fresh_until > now()) or (organization_id is not null and public.is_organization_member(organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[])));
create policy sku_public_select on public.marketplace_sku_links for select to anon
  using (approved_public and publication_state = 'published' and exists (select 1 from public.marketplace_catalog_projections p where p.id = projection_id and p.approved_public and p.publication_state = 'published' and p.fresh_until > now()));
create policy sku_member_select on public.marketplace_sku_links for select to authenticated
  using (approved_public and publication_state = 'published' or exists (select 1 from public.marketplace_catalog_projections p where p.id = projection_id and p.organization_id is not null and public.is_organization_member(p.organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[])));

create policy ecosystem_org_links_member_select on public.ecosystem_organization_links for select to authenticated
  using (public.is_organization_member(organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[]));
create policy profile_projection_self_select on public.profile_field_projections for select to authenticated
  using (user_id = auth.uid());

create policy review_assignments_self_select on public.application_review_assignments for select to authenticated using (reviewer_user_id = auth.uid());
create policy custody_locations_member_select on public.custody_locations for select to authenticated using (public.is_organization_member(organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[]) or (hub_application_id is not null and public.can_access_fulfillment_application(hub_application_id)));
create policy transactions_authorized_select on public.fulfillment_transactions for select to authenticated using (public.can_access_transaction(id));
create policy transaction_parties_authorized_select on public.fulfillment_transaction_parties for select to authenticated using (public.can_access_transaction(transaction_id));
create policy transaction_assignments_self_select on public.transaction_assignments for select to authenticated using (assignee_user_id = auth.uid());
create policy transaction_history_authorized_select on public.fulfillment_transaction_status_history for select to authenticated using (public.can_access_transaction(transaction_id));
create policy display_requests_authorized_select on public.hub_display_requests for select to authenticated using ((transaction_id is not null and public.can_access_transaction(transaction_id)) or created_by = auth.uid() or public.is_organization_member(brand_organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[]));
create policy display_requests_member_insert on public.hub_display_requests for insert to authenticated with check (created_by = auth.uid() and public.is_organization_member(brand_organization_id, array['owner','administrator','editor']::public.organization_member_role[]));
create policy forwarding_authorized_select on public.brand_forwarding_instructions for select to authenticated using (public.can_access_transaction(transaction_id));
create policy reservations_authorized_select on public.inventory_reservations for select to authenticated using (public.can_access_transaction(transaction_id));
create policy reservation_history_authorized_select on public.inventory_reservation_status_history for select to authenticated using (exists (select 1 from public.inventory_reservations r where r.id = reservation_id and public.can_access_transaction(r.transaction_id)));
create policy allocations_authorized_select on public.fulfillment_allocations for select to authenticated using (public.can_access_transaction(transaction_id));
create policy ledger_authorized_select on public.inventory_ledger for select to authenticated using (public.can_access_transaction(transaction_id));
create policy thresholds_member_select on public.stock_thresholds for select to authenticated using (exists (select 1 from public.custody_locations c where c.id = custody_location_id and public.is_organization_member(c.organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[])));
create policy fee_schedules_member_select on public.fee_schedules for select to authenticated using (public.is_organization_member(organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[]));
create policy fee_lines_member_select on public.fee_schedule_lines for select to authenticated using (exists (select 1 from public.fee_schedules f where f.id = fee_schedule_id and public.is_organization_member(f.organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[])));
create policy transaction_fees_authorized_select on public.transaction_fee_line_items for select to authenticated using (public.can_access_transaction(transaction_id));
create policy shipments_authorized_select on public.shipments for select to authenticated using (public.can_access_transaction(transaction_id));
create policy shipment_history_authorized_select on public.shipment_status_history for select to authenticated using (exists (select 1 from public.shipments s where s.id = shipment_id and public.can_access_transaction(s.transaction_id)));
create policy handoffs_authorized_select on public.shipment_handoffs for select to authenticated using (exists (select 1 from public.shipments s where s.id = shipment_id and public.can_access_transaction(s.transaction_id)));
create policy payment_declarations_authorized_select on public.payment_declarations for select to authenticated using (public.can_access_transaction(transaction_id));
create policy payment_confirmations_authorized_select on public.payment_confirmations for select to authenticated using (exists (select 1 from public.payment_declarations d where d.id = declaration_id and public.can_access_transaction(d.transaction_id)));
create policy payment_reconciliation_authorized_select on public.payment_reconciliations for select to authenticated using (public.can_access_transaction(transaction_id));
create policy messages_authorized_select on public.transaction_messages for select to authenticated using (public.can_access_transaction(transaction_id) and (visibility = 'parties' or exists (select 1 from public.transaction_assignments a where a.transaction_id = transaction_messages.transaction_id and a.assignee_user_id = auth.uid() and a.status in ('assigned','accepted'))));
create policy messages_authorized_insert on public.transaction_messages for insert to authenticated with check (sender_user_id = auth.uid() and message_type = 'message' and visibility = 'parties' and public.can_access_transaction(transaction_id));
create policy notifications_recipient_select on public.transaction_notifications for select to authenticated using (recipient_user_id = auth.uid());
create policy disputes_authorized_select on public.transaction_disputes for select to authenticated using (public.can_access_transaction(transaction_id) or assigned_reviewer_id = auth.uid());
create policy disputes_member_insert on public.transaction_disputes for insert to authenticated with check (opened_by = auth.uid() and public.can_access_transaction(transaction_id) and status = 'open' and assigned_reviewer_id is null);
create policy dispute_history_authorized_select on public.dispute_status_history for select to authenticated using (exists (select 1 from public.transaction_disputes d where d.id = dispute_id and (public.can_access_transaction(d.transaction_id) or d.assigned_reviewer_id = auth.uid())));
create policy documents_authorized_select on public.fulfillment_documents for select to authenticated using (public.can_access_transaction(transaction_id));
create policy document_versions_authorized_select on public.fulfillment_document_versions for select to authenticated using (exists (select 1 from public.fulfillment_documents d where d.id = document_id and public.can_access_transaction(d.transaction_id)));

revoke all on public.ecosystem_organization_links, public.profile_field_projections, public.application_review_assignments, public.marketplace_catalog_projections, public.marketplace_catalog_private,
  public.marketplace_sku_links, public.custody_locations, public.fulfillment_transactions, public.fulfillment_transaction_parties,
  public.transaction_assignments, public.fulfillment_transaction_status_history, public.hub_display_requests,
  public.brand_forwarding_instructions, public.inventory_reservations, public.inventory_reservation_status_history,
  public.fulfillment_allocations, public.inventory_ledger, public.stock_thresholds, public.fee_schedules,
  public.fee_schedule_lines, public.transaction_fee_line_items, public.shipments, public.shipment_status_history,
  public.shipment_handoffs, public.payment_declarations, public.payment_confirmations, public.payment_reconciliations,
  public.transaction_messages, public.transaction_notifications, public.transaction_disputes, public.dispute_status_history,
  public.fulfillment_documents, public.fulfillment_document_versions from public, anon, authenticated;

grant select on public.marketplace_catalog_projections, public.marketplace_sku_links to anon, authenticated;
grant select on public.ecosystem_organization_links, public.profile_field_projections, public.application_review_assignments, public.custody_locations, public.fulfillment_transactions,
  public.fulfillment_transaction_parties, public.transaction_assignments, public.fulfillment_transaction_status_history,
  public.hub_display_requests, public.brand_forwarding_instructions, public.inventory_reservations,
  public.inventory_reservation_status_history, public.fulfillment_allocations, public.inventory_ledger,
  public.stock_thresholds, public.fee_schedules, public.fee_schedule_lines, public.transaction_fee_line_items,
  public.shipments, public.shipment_status_history, public.shipment_handoffs, public.payment_declarations,
  public.payment_confirmations, public.payment_reconciliations, public.transaction_messages,
  public.transaction_notifications, public.transaction_disputes, public.dispute_status_history,
  public.fulfillment_documents, public.fulfillment_document_versions to authenticated;
grant insert on public.hub_display_requests, public.transaction_messages, public.transaction_disputes to authenticated;

-- Profile-sync mutations are orchestrated by the authenticated NegosyoDepot server.
-- A browser may inspect its own consent/run history through RLS, but cannot invoke
-- the service operation directly with the public Supabase client.
revoke insert, update on public.profile_sync_consents from authenticated;

revoke execute on function public.prevent_append_only_change() from public, anon, authenticated;
revoke execute on function public.is_assigned_application_reviewer(uuid, text[]) from public, anon;
revoke execute on function public.can_access_transaction(uuid) from public, anon;
revoke execute on function public.can_manage_transaction(uuid) from public, anon;
grant execute on function public.is_assigned_application_reviewer(uuid, text[]) to authenticated;
grant execute on function public.can_access_transaction(uuid) to authenticated;
grant execute on function public.can_manage_transaction(uuid) to authenticated;

comment on table public.marketplace_catalog_projections is 'Read-only MarketplacePH projection. MarketplacePH remains authoritative for identity, content, publication, price and sellable stock.';
comment on table public.inventory_ledger is 'Append-only NegosyoDepot operational custody ledger; never a second MarketplacePH sellable-stock total.';
comment on table public.payment_declarations is 'External payment declarations only. This schema does not hold/process funds or store payment credentials.';
