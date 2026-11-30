begin;
do $$
declare t text;
begin
  foreach t in array array[
    'fulfillment_design_approvals','fulfillment_service_requests','fulfillment_match_candidates',
    'transaction_party_acceptances','transaction_product_snapshots','inventory_receipt_details',
    'inventory_allocation_zones','payment_evidence','payment_allocations','payment_status_history',
    'fulfillment_document_payloads','fulfillment_document_acknowledgements','notification_preferences',
    'notification_deliveries','fulfillment_conduct_reports','fulfillment_enforcement_actions',
    'fulfillment_enforcement_appeals','fulfillment_command_receipts','fulfillment_rate_limits'
  ] loop
    if not (select relrowsecurity from pg_class where oid=('public.'||t)::regclass) then
      raise exception 'RLS disabled on %',t;
    end if;
  end loop;
  if exists(select 1 from information_schema.role_table_grants where grantee in ('anon','authenticated') and table_schema='public' and table_name in ('fulfillment_design_approvals','fulfillment_rate_limits') and privilege_type<>'SELECT') then
    raise exception 'browser mutation grant found';
  end if;
  if (select public from storage.buckets where id='fulfillment-payment-evidence') then
    raise exception 'payment evidence bucket is public';
  end if;
  if (select count(*) from public.fulfillment_design_approvals)<>0 then
    raise exception 'approval gate must not be pre-approved';
  end if;
  if not exists(select 1 from pg_trigger where tgname='product_snapshot_append_only' and not tgisinternal) then
    raise exception 'product snapshots are not append-only';
  end if;
  if exists(select 1 from information_schema.columns where table_schema='public' and table_name in ('payment_declarations','payment_evidence') and column_name in ('card_number','account_password','wallet_secret','cvv','pin')) then
    raise exception 'reusable financial credential column found';
  end if;
  if has_function_privilege('authenticated','public.append_inventory_event_atomic(uuid,uuid,uuid,text,integer,text,bigint,text,uuid,jsonb,uuid)','EXECUTE') then
    raise exception 'browser can call inventory operation';
  end if;
end $$;
rollback;
