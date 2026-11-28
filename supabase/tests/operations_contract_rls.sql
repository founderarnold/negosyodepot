-- Synthetic staging-only authorization and append-only behavior tests.
begin;

insert into auth.users (id, email) values
  ('41111111-1111-4111-8111-111111111111', 'ops-owner1@example.invalid'),
  ('42222222-2222-4222-8222-222222222222', 'ops-owner2@example.invalid'),
  ('43333333-3333-4333-8333-333333333333', 'ops-reviewer@example.invalid'),
  ('44444444-4444-4444-8444-444444444444', 'ops-admin@example.invalid'),
  ('45555555-5555-4555-8555-555555555555', 'ops-outsider@example.invalid');

insert into public.organizations (id, created_by, display_name, organization_type) values
  ('ba111111-1111-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', 'Synthetic Brand One', 'brand'),
  ('ba222222-2222-4222-8222-222222222222', '42222222-2222-4222-8222-222222222222', 'Synthetic Brand Two', 'brand');
insert into public.organization_memberships (organization_id, user_id, role, status) values
  ('ba111111-1111-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', 'owner', 'active'),
  ('ba222222-2222-4222-8222-222222222222', '42222222-2222-4222-8222-222222222222', 'owner', 'active');

insert into public.ecosystem_identity_links (id, user_id, subject, verified_email, source_version) values
  ('aa111111-1111-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', 'synthetic-subject-one', 'ops-owner1@example.invalid', 'synthetic-v1');
insert into public.profile_sync_consents (id, user_id, source_system, purpose, consent_version, approved_fields, field_visibility) values
  ('ab111111-1111-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', 'flameph', 'Synthetic profile sync authorization test only.', 'negosyodepot-profile-sync-v1', array['display_name'], '{"display_name":"members"}');
insert into public.profile_sync_runs (id, user_id, consent_id, source_system, source_subject, source_version, idempotency_key, status, approved_fields) values
  ('ac111111-1111-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', 'ab111111-1111-4111-8111-111111111111', 'flameph', 'synthetic-subject-one', 'synthetic-v1', 'synthetic-sync-idempotency-one', 'succeeded', array['display_name']);
insert into public.profile_field_projections (id, user_id, consent_id, field_name, field_value, source_version, destination_visibility, is_published, source_updated_at) values
  ('ad111111-1111-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', 'ab111111-1111-4111-8111-111111111111', 'display_name', '"Synthetic Member"', 'synthetic-v1', 'members', true, now());

insert into public.marketplace_catalog_projections
  (id, source_listing_id, organization_id, title, description, publication_state, commercial_price_minor, catalog_version, price_version, approved_public, source_updated_at, fresh_until)
values
  ('ca111111-1111-4111-8111-111111111111', 'synthetic-listing-public', 'ba111111-1111-4111-8111-111111111111', 'Synthetic Public Product', 'Synthetic only', 'published', 10000, 1, 1, true, now(), now() + interval '1 day'),
  ('ca222222-2222-4222-8222-222222222222', 'synthetic-listing-private', 'ba222222-2222-4222-8222-222222222222', 'Synthetic Private Product', 'Synthetic only', 'draft', 20000, 1, 1, false, now(), now() + interval '1 day');
insert into public.marketplace_sku_links
  (id, projection_id, source_sku_id, publication_state, commercial_price_minor, catalog_version, price_version, inventory_version, approved_public, source_updated_at)
values
  ('cb111111-1111-4111-8111-111111111111', 'ca111111-1111-4111-8111-111111111111', 'synthetic-sku-public', 'published', 10000, 1, 1, 1, true, now()),
  ('cb222222-2222-4222-8222-222222222222', 'ca222222-2222-4222-8222-222222222222', 'synthetic-sku-private', 'draft', 20000, 1, 1, 1, false, now());
insert into public.marketplace_catalog_private (projection_id, source_payload_sha256, source_store_id, last_event_id) values
  ('ca111111-1111-4111-8111-111111111111', repeat('a',64), 'synthetic-store', 'synthetic-event-1');

insert into public.fulfillment_applications (id, created_by, organization_id, role, idempotency_key) values
  ('da111111-1111-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', 'ba111111-1111-4111-8111-111111111111', 'brand_owner', 'synthetic-app-owner1'),
  ('da222222-2222-4222-8222-222222222222', '42222222-2222-4222-8222-222222222222', 'ba222222-2222-4222-8222-222222222222', 'brand_owner', 'synthetic-app-owner2');
insert into public.application_evidence (id, application_id, uploaded_by, object_path, evidence_type, original_filename, content_type, byte_size) values
  ('db111111-1111-4111-8111-111111111111', 'da111111-1111-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', 'synthetic/owner1/evidence.pdf', 'synthetic', 'evidence.pdf', 'application/pdf', 100),
  ('db222222-2222-4222-8222-222222222222', 'da222222-2222-4222-8222-222222222222', '42222222-2222-4222-8222-222222222222', 'synthetic/owner2/evidence.pdf', 'synthetic', 'evidence.pdf', 'application/pdf', 100);

insert into public.platform_role_assignments (user_id, role, granted_by, reason) values
  ('43333333-3333-4333-8333-333333333333', 'application_reviewer', '43333333-3333-4333-8333-333333333333', 'Synthetic assigned reviewer'),
  ('44444444-4444-4444-8444-444444444444', 'operations_admin', '44444444-4444-4444-8444-444444444444', 'Synthetic least-privileged admin');
insert into public.application_review_assignments (application_id, reviewer_user_id, review_scope, assigned_by) values
  ('da111111-1111-4111-8111-111111111111', '43333333-3333-4333-8333-333333333333', 'application', '44444444-4444-4444-8444-444444444444'),
  ('da111111-1111-4111-8111-111111111111', '43333333-3333-4333-8333-333333333333', 'evidence', '44444444-4444-4444-8444-444444444444');

insert into public.custody_locations (id, organization_id, hub_application_id, location_type, public_name, created_by) values
  ('dc111111-1111-4111-8111-111111111111', 'ba111111-1111-4111-8111-111111111111', 'da111111-1111-4111-8111-111111111111', 'hub', 'Synthetic Hub One', '41111111-1111-4111-8111-111111111111'),
  ('dc222222-2222-4222-8222-222222222222', 'ba222222-2222-4222-8222-222222222222', 'da222222-2222-4222-8222-222222222222', 'hub', 'Synthetic Hub Two', '42222222-2222-4222-8222-222222222222');
insert into public.fulfillment_transactions (id, created_by, organization_id, status, idempotency_key) values
  ('dd111111-1111-4111-8111-111111111111', '41111111-1111-4111-8111-111111111111', 'ba111111-1111-4111-8111-111111111111', 'requested', 'synthetic-tx-owner1'),
  ('dd222222-2222-4222-8222-222222222222', '42222222-2222-4222-8222-222222222222', 'ba222222-2222-4222-8222-222222222222', 'requested', 'synthetic-tx-owner2');
insert into public.transaction_assignments (transaction_id, assignee_user_id, assignment_role, assigned_by) values
  ('dd111111-1111-4111-8111-111111111111', '43333333-3333-4333-8333-333333333333', 'operations', '44444444-4444-4444-8444-444444444444');
insert into public.inventory_ledger
  (id, transaction_id, sku_link_id, custody_location_id, event_type, quantity_delta, event_id, aggregate_version, correlation_id, occurred_at)
values
  ('de111111-1111-4111-8111-111111111111', 'dd111111-1111-4111-8111-111111111111', 'cb111111-1111-4111-8111-111111111111', 'dc111111-1111-4111-8111-111111111111', 'received', 5, 'synthetic-ledger-event-1', 1, 'df111111-1111-4111-8111-111111111111', now());

set local role anon;
do $$ begin
  if (select count(*) from public.marketplace_catalog_projections) <> 1 then raise exception 'anonymous catalog projection leaked or disappeared'; end if;
  if (select count(*) from public.marketplace_sku_links) <> 1 then raise exception 'anonymous SKU projection leaked or disappeared'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '41111111-1111-4111-8111-111111111111', true);
do $$ begin
  if (select count(*) from public.fulfillment_transactions) <> 1 then raise exception 'member transaction isolation failed'; end if;
  if (select count(*) from public.application_evidence) <> 1 then raise exception 'member private evidence isolation failed'; end if;
  if (select count(*) from public.profile_field_projections) <> 1 then raise exception 'member profile projection access failed'; end if;
  if (select count(*) from public.profile_sync_runs) <> 1 then raise exception 'member sync audit access failed'; end if;
  begin
    insert into public.profile_sync_consents (user_id, source_system, purpose, consent_version, approved_fields)
    values ('41111111-1111-4111-8111-111111111111','flameph','Browser service operation must be denied.','bad',array['display_name']);
    raise exception 'browser_sync_consent_write_was_not_blocked';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.inventory_ledger (transaction_id, sku_link_id, custody_location_id, event_type, quantity_delta, event_id, aggregate_version, correlation_id, occurred_at)
    values ('dd111111-1111-4111-8111-111111111111','cb111111-1111-4111-8111-111111111111','dc111111-1111-4111-8111-111111111111','received',1,'browser-forbidden',2,gen_random_uuid(),now());
    raise exception 'browser_inventory_write_was_not_blocked';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub', '43333333-3333-4333-8333-333333333333', true);
do $$ begin
  if (select count(*) from public.fulfillment_applications) <> 1 then raise exception 'reviewer application assignment scope failed'; end if;
  if (select count(*) from public.application_evidence) <> 1 then raise exception 'reviewer evidence assignment scope failed'; end if;
  if (select count(*) from public.fulfillment_transactions) <> 1 then raise exception 'reviewer transaction assignment scope failed'; end if;
end $$;

select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
do $$ begin
  if exists (select 1 from public.fulfillment_applications) then raise exception 'unassigned administrator can read applications'; end if;
  if exists (select 1 from public.application_evidence) then raise exception 'unassigned administrator can read private evidence'; end if;
  if exists (select 1 from public.fulfillment_transactions) then raise exception 'unassigned administrator can read transactions'; end if;
end $$;

select set_config('request.jwt.claim.sub', '45555555-5555-4555-8555-555555555555', true);
do $$ begin
  if exists (select 1 from public.profile_field_projections) then raise exception 'other member can read profile projection'; end if;
  if exists (select 1 from public.profile_sync_runs) then raise exception 'other member can read sync audit'; end if;
end $$;
reset role;

do $$ begin
  begin
    insert into public.profile_sync_runs (user_id, consent_id, source_system, source_subject, source_version, idempotency_key, status, approved_fields)
    values ('41111111-1111-4111-8111-111111111111','ab111111-1111-4111-8111-111111111111','flameph','synthetic-subject-one','synthetic-v1','synthetic-sync-idempotency-one','queued',array['display_name']);
    raise exception 'duplicate_sync_event_was_not_blocked';
  exception when unique_violation then null; end;
end $$;

do $$ begin
  begin
    update public.inventory_ledger set quantity_delta = 99 where id = 'de111111-1111-4111-8111-111111111111';
    raise exception 'append_only_update_was_not_blocked';
  exception when others then
    if sqlerrm = 'append_only_update_was_not_blocked' then raise; end if;
  end;
  begin
    delete from public.inventory_ledger where id = 'de111111-1111-4111-8111-111111111111';
    raise exception 'append_only_delete_was_not_blocked';
  exception when others then
    if sqlerrm = 'append_only_delete_was_not_blocked' then raise; end if;
  end;
end $$;

rollback;
