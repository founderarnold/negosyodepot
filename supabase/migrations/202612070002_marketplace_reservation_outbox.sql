-- Every pending reservation must be decided by MarketplacePH, which owns
-- sellable inventory. This trigger makes the request durable regardless of
-- which approved application flow created the reservation.

create or replace function public.enqueue_marketplace_reservation_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  source_sku text;
begin
  if new.status <> 'pending_source_acceptance' then
    return new;
  end if;

  select source_sku_id into source_sku
  from public.marketplace_sku_links
  where id = new.sku_link_id;

  if source_sku is null or char_length(source_sku) < 1 then
    raise exception 'marketplace_source_sku_missing';
  end if;

  insert into public.integration_outbox(
    destination_system,
    event_type,
    aggregate_type,
    aggregate_id,
    aggregate_version,
    idempotency_key,
    payload,
    status
  ) values (
    'marketplaceph',
    'fulfillment.reservation.requested',
    'inventory_reservation',
    new.id::text,
    new.expected_inventory_version,
    'reservation-requested:' || new.id::text,
    jsonb_build_object(
      'reservationId', new.id,
      'transactionId', new.transaction_id,
      'sourceSkuId', source_sku,
      'quantity', new.quantity,
      'expectedInventoryVersion', new.expected_inventory_version,
      'expiresAt', new.expires_at
    ),
    'pending'
  ) on conflict (idempotency_key) do nothing;

  return new;
end;
$$;

create trigger inventory_reservation_marketplace_outbox
after insert on public.inventory_reservations
for each row execute function public.enqueue_marketplace_reservation_request();

revoke all on function public.enqueue_marketplace_reservation_request() from public, anon, authenticated;

comment on function public.enqueue_marketplace_reservation_request is
  'Durably requests an authoritative MarketplacePH inventory decision for every pending reservation.';
