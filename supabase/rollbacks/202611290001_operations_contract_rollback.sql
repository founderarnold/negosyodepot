-- Staging-only rollback for 202611290001_operations_contract.sql.
-- This removes Prompt 5 operational records. Take a fresh backup first.
begin;

-- Restore the foundation access functions before removing reviewer assignments.
create or replace function public.can_access_fulfillment_application(target_application uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.fulfillment_applications a where a.id = target_application and (
    a.created_by = auth.uid()
    or (a.organization_id is not null and public.is_organization_member(a.organization_id, array['owner','administrator','editor','viewer']::public.organization_member_role[]))
    or public.has_platform_role(array['application_reviewer','accreditation_reviewer','operations_admin','security_admin']::public.platform_role[])
  ));
$$;
create or replace function public.can_edit_fulfillment_application(target_application uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.fulfillment_applications a where a.id = target_application and (
    ((a.created_by = auth.uid() or (a.organization_id is not null and public.is_organization_member(a.organization_id, array['owner','administrator','editor']::public.organization_member_role[]))) and a.status in ('draft','more_information_required'))
    or public.has_platform_role(array['application_reviewer','accreditation_reviewer','operations_admin']::public.platform_role[])
  ));
$$;

drop function if exists public.can_manage_transaction(uuid);
drop function if exists public.can_access_transaction(uuid);
drop function if exists public.is_assigned_application_reviewer(uuid,text[]);
drop table if exists public.fulfillment_document_versions;
drop table if exists public.fulfillment_documents;
drop table if exists public.dispute_status_history;
drop table if exists public.transaction_disputes;
drop table if exists public.transaction_notifications;
drop table if exists public.transaction_messages;
drop table if exists public.payment_reconciliations;
drop table if exists public.payment_confirmations;
drop table if exists public.payment_declarations;
drop table if exists public.shipment_handoffs;
drop table if exists public.shipment_status_history;
drop table if exists public.shipments;
drop table if exists public.transaction_fee_line_items;
drop table if exists public.fee_schedule_lines;
drop table if exists public.fee_schedules;
drop table if exists public.stock_thresholds;
drop table if exists public.inventory_ledger;
drop table if exists public.fulfillment_allocations;
drop table if exists public.inventory_reservation_status_history;
drop table if exists public.inventory_reservations;
drop table if exists public.brand_forwarding_instructions;
drop table if exists public.hub_display_requests;
drop table if exists public.fulfillment_transaction_status_history;
drop table if exists public.transaction_assignments;
drop table if exists public.fulfillment_transaction_parties;
drop table if exists public.fulfillment_transactions;
drop table if exists public.custody_locations;
drop table if exists public.marketplace_sku_links;
drop table if exists public.marketplace_catalog_private;
drop table if exists public.marketplace_catalog_projections;
drop table if exists public.application_review_assignments;
drop table if exists public.profile_field_projections;
drop table if exists public.ecosystem_organization_links;
drop function if exists public.prevent_append_only_change();
drop type if exists public.dispute_status;
drop type if exists public.shipment_status;
drop type if exists public.reservation_status;
drop type if exists public.transaction_status;
drop type if exists public.review_assignment_status;

-- Restore the foundation reviewer guards and browser consent grants exactly as
-- they existed before the operations contract. Production remains out of scope.
create or replace function public.guard_member_application_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.has_platform_role(array['application_reviewer','accreditation_reviewer','operations_admin']::public.platform_role[]) then
    if old.status not in ('draft','more_information_required') then raise exception 'application_not_editable'; end if;
    if new.created_by <> old.created_by or new.organization_id is distinct from old.organization_id or new.role <> old.role or new.status <> old.status or new.reference_number <> old.reference_number or new.source_system <> old.source_system or new.source_application_id is distinct from old.source_application_id or new.decided_at is distinct from old.decided_at or new.expires_at is distinct from old.expires_at or new.archived_at is distinct from old.archived_at then raise exception 'protected_application_fields'; end if;
  end if;
  return new;
end; $$;
create or replace function public.guard_service_area_review_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.has_platform_role(array['application_reviewer','accreditation_reviewer','operations_admin']::public.platform_role[]) and (new.approved <> old.approved or new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at) then raise exception 'review_fields_are_protected'; end if;
  return new;
end; $$;
create or replace function public.guard_provider_review_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.has_platform_role(array['application_reviewer','accreditation_reviewer','operations_admin']::public.platform_role[]) and new.credentials_review_status <> old.credentials_review_status then raise exception 'review_fields_are_protected'; end if;
  return new;
end; $$;
grant insert, update on public.profile_sync_consents to authenticated;
commit;
