begin;

do $$
declare
  table_name text;
  required_tables text[] := array[
    'ecosystem_organization_links', 'profile_field_projections', 'application_review_assignments',
    'marketplace_catalog_projections', 'marketplace_catalog_private', 'marketplace_sku_links',
    'custody_locations', 'fulfillment_transactions', 'fulfillment_transaction_parties',
    'transaction_assignments', 'fulfillment_transaction_status_history', 'hub_display_requests',
    'brand_forwarding_instructions', 'inventory_reservations', 'inventory_reservation_status_history',
    'fulfillment_allocations', 'inventory_ledger', 'stock_thresholds', 'fee_schedules',
    'fee_schedule_lines', 'transaction_fee_line_items', 'shipments', 'shipment_status_history',
    'shipment_handoffs', 'payment_declarations', 'payment_confirmations', 'payment_reconciliations',
    'transaction_messages', 'transaction_notifications', 'transaction_disputes',
    'dispute_status_history', 'fulfillment_documents', 'fulfillment_document_versions'
  ];
begin
  foreach table_name in array required_tables loop
    if not exists (
      select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = table_name and c.relkind = 'r' and c.relrowsecurity
    ) then raise exception 'Missing table or RLS disabled: public.%', table_name; end if;
  end loop;
end;
$$;

do $$
begin
  if not has_table_privilege('anon', 'public.marketplace_catalog_projections', 'SELECT')
     or not has_table_privilege('anon', 'public.marketplace_sku_links', 'SELECT') then
    raise exception 'anonymous public catalog grants are missing';
  end if;
  if has_table_privilege('anon', 'public.fulfillment_transactions', 'SELECT')
     or has_table_privilege('anon', 'public.application_evidence', 'SELECT')
     or has_table_privilege('anon', 'public.profile_field_projections', 'SELECT') then
    raise exception 'anonymous role has private access';
  end if;
  if has_table_privilege('authenticated', 'public.marketplace_catalog_private', 'SELECT')
     or has_table_privilege('authenticated', 'public.inventory_ledger', 'INSERT')
     or has_table_privilege('authenticated', 'public.inventory_reservations', 'INSERT')
     or has_table_privilege('authenticated', 'public.payment_confirmations', 'INSERT')
     or has_table_privilege('authenticated', 'public.integration_outbox', 'SELECT') then
    raise exception 'browser role has a service-operation grant';
  end if;
  if not has_function_privilege('authenticated', 'public.can_access_transaction(uuid)', 'EXECUTE') then
    raise exception 'transaction access helper is unavailable to authenticated RLS';
  end if;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'inventory_ledger_append_only' and not tgisinternal) then
    raise exception 'inventory ledger append-only trigger is missing';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename in ('inventory_ledger','integration_outbox','integration_inbox','marketplace_catalog_private')
      and roles && array['anon'::name]
  ) then raise exception 'private service table exposes an anonymous policy'; end if;
end;
$$;

rollback;
