begin;

do $$ begin
  if not (select relrowsecurity from pg_class where oid='public.security_rate_limits'::regclass) then
    raise exception 'security rate limits lack RLS';
  end if;
  if has_table_privilege('authenticated','public.security_rate_limits','SELECT') then
    raise exception 'browser can inspect hashed rate-limit identities';
  end if;
  if has_function_privilege('authenticated','public.consume_security_rate_limit(text,text,integer,integer)','EXECUTE') then
    raise exception 'browser can bypass server rate-limit policy';
  end if;
  if has_function_privilege('authenticated','public.apply_marketplace_reservation_decision(uuid,text,text,bigint,text)','EXECUTE') then
    raise exception 'browser can self-approve a reservation';
  end if;
  if has_table_privilege('authenticated','public.reservation_release_requests','SELECT')
     or has_function_privilege('authenticated','public.queue_marketplace_reservation_release(uuid,text,uuid)','EXECUTE')
     or has_function_privilege('authenticated','public.apply_marketplace_reservation_release(uuid,text,text,bigint)','EXECUTE') then
    raise exception 'browser can inspect or alter reservation release';
  end if;
end $$;

do $$ declare r record; begin
  select * into r from public.consume_security_rate_limit(repeat('a',64),'synthetic_test',2,60);
  if not r.allowed or r.request_count <> 1 then raise exception 'first request was not allowed'; end if;
  select * into r from public.consume_security_rate_limit(repeat('a',64),'synthetic_test',2,60);
  if not r.allowed or r.request_count <> 2 then raise exception 'second request was not allowed'; end if;
  select * into r from public.consume_security_rate_limit(repeat('a',64),'synthetic_test',2,60);
  if r.allowed or r.request_count <> 3 or r.retry_after_seconds < 1 then raise exception 'limit was not enforced'; end if;
end $$;

insert into auth.users(id,email) values ('e1111111-1111-4111-8111-111111111111','reservation@example.invalid');
insert into public.organizations(id,created_by,display_name,organization_type) values
 ('ea111111-1111-4111-8111-111111111111','e1111111-1111-4111-8111-111111111111','Synthetic Reservation Brand','brand');
insert into public.marketplace_catalog_projections(id,source_listing_id,organization_id,title,publication_state,catalog_version,approved_public,source_updated_at,fresh_until)
 values('eb111111-1111-4111-8111-111111111111','listing-security-test','ea111111-1111-4111-8111-111111111111','Synthetic Listing','published',4,true,now(),now()+interval '15 minutes');
insert into public.marketplace_sku_links(id,projection_id,source_sku_id,publication_state,catalog_version,inventory_version,approved_public,source_updated_at)
 values('ec111111-1111-4111-8111-111111111111','eb111111-1111-4111-8111-111111111111','sku-security-test','published',4,7,true,now());
insert into public.fulfillment_transactions(id,created_by,organization_id,status,idempotency_key)
 values('ed111111-1111-4111-8111-111111111111','e1111111-1111-4111-8111-111111111111','ea111111-1111-4111-8111-111111111111','requested','security-reservation-tx');
insert into public.inventory_reservations(id,transaction_id,sku_link_id,requested_by,quantity,expected_inventory_version,price_snapshot_minor,price_version,expires_at,idempotency_key)
 values('ee111111-1111-4111-8111-111111111111','ed111111-1111-4111-8111-111111111111','ec111111-1111-4111-8111-111111111111','e1111111-1111-4111-8111-111111111111',3,7,10000,4,now()+interval '10 minutes','security-reservation');

do $$ declare queued record; begin
  select * into queued from public.integration_outbox
  where idempotency_key = 'reservation-requested:ee111111-1111-4111-8111-111111111111';
  if not found or queued.event_type <> 'fulfillment.reservation.requested'
     or queued.destination_system <> 'marketplaceph'
     or queued.payload->>'sourceSkuId' <> 'sku-security-test'
     or (queued.payload->>'quantity')::integer <> 3
     or queued.aggregate_version <> 7 then
    raise exception 'authoritative reservation request was not queued correctly';
  end if;
  if has_function_privilege('authenticated','public.enqueue_marketplace_reservation_request()','EXECUTE') then
    raise exception 'browser can enqueue authoritative reservation requests';
  end if;
end $$;

do $$ declare r record; begin
  begin
    perform * from public.apply_marketplace_reservation_decision('ee111111-1111-4111-8111-111111111111','marketplace-event-stale','accepted',6,'accepted');
    raise exception 'stale source inventory version accepted';
  exception when others then
    if sqlerrm = 'stale source inventory version accepted' then raise; end if;
  end;
  select * into r from public.apply_marketplace_reservation_decision('ee111111-1111-4111-8111-111111111111','marketplace-event-0001','accepted',7,'reserved');
  if r.reservation_status <> 'accepted' or r.duplicate then raise exception 'authoritative acceptance failed'; end if;
  select * into r from public.apply_marketplace_reservation_decision('ee111111-1111-4111-8111-111111111111','marketplace-event-0001','accepted',7,'reserved');
  if not r.duplicate then raise exception 'event replay was not idempotent'; end if;
  begin
    perform * from public.apply_marketplace_reservation_decision('ee111111-1111-4111-8111-111111111111','marketplace-event-race2','rejected',8,'rejected');
    raise exception 'competing reservation decision succeeded';
  exception when others then
    if sqlerrm = 'competing reservation decision succeeded' then raise; end if;
  end;
  if (select count(*) from public.inventory_reservation_status_history where reservation_id='ee111111-1111-4111-8111-111111111111') <> 1 then
    raise exception 'reservation decision history is not exactly once';
  end if;
end $$;

do $$ declare r record; queued integer; begin
  if not public.queue_marketplace_reservation_release(
    'ee111111-1111-4111-8111-111111111111','released','e1111111-1111-4111-8111-111111111111') then
    raise exception 'release request was not queued';
  end if;
  if public.queue_marketplace_reservation_release(
    'ee111111-1111-4111-8111-111111111111','released','e1111111-1111-4111-8111-111111111111') then
    raise exception 'release request was queued twice';
  end if;
  if (select count(*) from public.integration_outbox where event_type='fulfillment.reservation.release_requested') <> 1 then
    raise exception 'release outbox event is not exactly once';
  end if;
  begin
    insert into public.fulfillment_allocations(transaction_id,reservation_id,sku_link_id,custody_location_id,quantity,status)
    values('ed111111-1111-4111-8111-111111111111','ee111111-1111-4111-8111-111111111111',
      'ec111111-1111-4111-8111-111111111111','e3111111-1111-4111-8111-111111111111',1,'planned');
    raise exception 'allocation succeeded after release request';
  exception when others then
    if sqlerrm = 'allocation succeeded after release request' or sqlerrm <> 'reservation_release_pending' then raise; end if;
  end;
  select * into r from public.apply_marketplace_reservation_release(
    'ee111111-1111-4111-8111-111111111111','marketplace-release-0001','released',8);
  if r.reservation_status <> 'released' or r.duplicate then raise exception 'source release was not applied'; end if;
  select * into r from public.apply_marketplace_reservation_release(
    'ee111111-1111-4111-8111-111111111111','marketplace-release-0001','released',8);
  if not r.duplicate or (select count(*) from public.inventory_reservation_status_history
    where reservation_id='ee111111-1111-4111-8111-111111111111') <> 2 then
    raise exception 'source release replay was not idempotent';
  end if;

  insert into public.inventory_reservations(id,transaction_id,sku_link_id,requested_by,quantity,
    expected_inventory_version,price_snapshot_minor,price_version,expires_at,idempotency_key)
  values('ef111111-1111-4111-8111-111111111111','ed111111-1111-4111-8111-111111111111',
    'ec111111-1111-4111-8111-111111111111','e1111111-1111-4111-8111-111111111111',
    1,9,10000,4,now()+interval '10 minutes','security-expiry-reservation');
  perform * from public.apply_marketplace_reservation_decision(
    'ef111111-1111-4111-8111-111111111111','marketplace-event-0002','accepted',9,'reserved');
  update public.inventory_reservations set expires_at=now()-interval '1 second'
    where id='ef111111-1111-4111-8111-111111111111';
  select public.queue_due_marketplace_reservation_releases(50) into queued;
  if queued <> 1 or (select reason from public.reservation_release_requests
    where reservation_id='ef111111-1111-4111-8111-111111111111') <> 'expired' then
    raise exception 'due expiry was not queued';
  end if;
  select * into r from public.apply_marketplace_reservation_release(
    'ef111111-1111-4111-8111-111111111111','marketplace-expired-0001','expired',10);
  if r.reservation_status <> 'expired' or r.duplicate then raise exception 'source expiry was not applied'; end if;
end $$;

rollback;
